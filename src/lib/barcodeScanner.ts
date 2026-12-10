import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';

type NativeBarcodeDetector = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

type NativeBarcodeDetectorConstructor = new (options?: {
  formats?: string[];
}) => NativeBarcodeDetector;

function createZxingReader(): BrowserMultiFormatReader {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
  ]);
  return new BrowserMultiFormatReader(hints);
}

function getNativeDetector(): NativeBarcodeDetector | null {
  const ctor = (globalThis as { BarcodeDetector?: NativeBarcodeDetectorConstructor })
    .BarcodeDetector;
  if (!ctor) return null;
  try {
    return new ctor({
      formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'],
    });
  } catch {
    return null;
  }
}

/**
 * Stretches grayscale contrast on a canvas region so washed-out or glossy
 * packaged-food barcodes become sharp black-on-white bars for ZXing.
 */
function stretchCanvasContrast(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  const { width, height } = canvas;
  const img = ctx.getImageData(0, 0, width, height);
  const data = img.data;
  const lum = new Uint8ClampedArray(width * height);

  let minLum = 255;
  let maxLum = 0;

  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const y = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    lum[p] = y;
    if (y < minLum) minLum = y;
    if (y > maxLum) maxLum = y;
  }

  const range = Math.max(1, maxLum - minLum);
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const norm = ((lum[p] - minLum) / range) * 255;
    // Slight S-curve push around midpoint helps faded thermal/flexo barcodes on pouches.
    const boosted = norm < 128 ? norm * 0.85 : Math.min(255, norm * 1.12);
    const val = Math.min(255, Math.max(0, Math.round(boosted)));
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
  }

  ctx.putImageData(img, 0, 0);
}

function tryZxingDecode(reader: BrowserMultiFormatReader, canvas: HTMLCanvasElement): string | null {
  try {
    const result = reader.decodeFromCanvas(canvas);
    const text = result.getText()?.trim();
    return text || null;
  } catch {
    return null;
  }
}

export type CameraScannerHandle = {
  stop: () => void;
  toggleTorch: (on: boolean) => Promise<boolean>;
};

export type CameraStartOptions = {
  video: HTMLVideoElement;
  deviceId?: string;
  onResolution?: (label: string, torchSupported: boolean) => void;
  onDetected: (code: string) => void;
  onError: (message: string) => void;
};

/**
 * Starts an HD camera barcode scanner combining:
 * 1. High-resolution MediaStream + continuous autofocus (when supported)
 * 2. Native BarcodeDetector API (when available in Chrome/Edge/Android)
 * 3. Multi-pass ZXing decoding (full frame + contrast-stretched scan ROI + 90-deg rotation)
 */
export async function startEnhancedCameraScanner(
  opts: CameraStartOptions
): Promise<CameraScannerHandle> {
  if (!navigator.mediaDevices?.getUserMedia) {
    opts.onError('Camera API is unavailable in this browser context. Use HTTPS or localhost.');
    return { stop: () => undefined, toggleTorch: async () => false };
  }

  const reader = createZxingReader();
  const nativeDetector = getNativeDetector();

  const videoConstraints: MediaTrackConstraints = opts.deviceId
    ? {
        deviceId: { exact: opts.deviceId },
        width: { ideal: 1920, min: 640 },
        height: { ideal: 1080, min: 480 },
      }
    : {
        facingMode: { ideal: 'environment' },
        width: { ideal: 1920, min: 640 },
        height: { ideal: 1080, min: 480 },
      };

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: videoConstraints,
      audio: false,
    });
  } catch {
    opts.onError(
      'Camera permission denied or device unavailable. Allow camera access or use image upload / manual entry.'
    );
    return { stop: () => undefined, toggleTorch: async () => false };
  }

  const track = stream.getVideoTracks()[0];
  if (track) {
    try {
      await track.applyConstraints({
        advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
      });
    } catch {
      // Many laptop webcams have fixed focus; ignore cleanly.
    }
  }

  opts.video.srcObject = stream;
  await opts.video.play().catch(() => undefined);

  const torchSupported = Boolean(
    track &&
      typeof track.getCapabilities === 'function' &&
      'torch' in (track.getCapabilities() as Record<string, unknown>)
  );

  const fullCanvas = document.createElement('canvas');
  const roiCanvas = document.createElement('canvas');
  const rotCanvas = document.createElement('canvas');

  let stopped = false;
  let frameCounter = 0;
  let timerId: number | undefined;
  let reportedRes = false;

  const stop = () => {
    stopped = true;
    if (timerId !== undefined) window.clearTimeout(timerId);
    stream.getTracks().forEach((t) => t.stop());
    if (opts.video.srcObject === stream) {
      opts.video.srcObject = null;
    }
  };

  const toggleTorch = async (on: boolean): Promise<boolean> => {
    if (!track || !torchSupported) return false;
    try {
      await track.applyConstraints({
        advanced: [{ torch: on } as MediaTrackConstraintSet],
      });
      return true;
    } catch {
      return false;
    }
  };

  const scanTick = async () => {
    if (stopped) return;
    const v = opts.video;

    if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
      if (!reportedRes) {
        reportedRes = true;
        opts.onResolution?.(`${v.videoWidth}×${v.videoHeight}`, torchSupported);
      }

      // 1. Native hardware/browser detector (fastest on supported Chrome/Android builds).
      if (nativeDetector) {
        try {
          const hits = await nativeDetector.detect(v);
          const hit = hits.find((h) => h.rawValue && /^\d{8,14}$/.test(h.rawValue.trim()));
          if (hit?.rawValue && !stopped) {
            stop();
            opts.onDetected(hit.rawValue.trim());
            return;
          }
        } catch {
          // Fall through to ZXing passes.
        }
      }

      // 2. Cropped center ROI with contrast stretching (targets the yellow scan box).
      const roiW = Math.max(240, Math.round(v.videoWidth * 0.72));
      const roiH = Math.max(180, Math.round(v.videoHeight * 0.76));
      const roiX = Math.round((v.videoWidth - roiW) / 2);
      const roiY = Math.round((v.videoHeight - roiH) / 2);

      roiCanvas.width = roiW;
      roiCanvas.height = roiH;
      const roiCtx = roiCanvas.getContext('2d', { willReadFrequently: true });
      if (roiCtx) {
        roiCtx.drawImage(v, roiX, roiY, roiW, roiH, 0, 0, roiW, roiH);
        const directRoi = tryZxingDecode(reader, roiCanvas);
        if (directRoi && !stopped) {
          stop();
          opts.onDetected(directRoi);
          return;
        }

        stretchCanvasContrast(roiCanvas);
        const stretchedRoi = tryZxingDecode(reader, roiCanvas);
        if (stretchedRoi && !stopped) {
          stop();
          opts.onDetected(stretchedRoi);
          return;
        }
      }

      // 3. Every 3rd frame: check full frame + 90-degree rotated ROI for vertical barcodes.
      frameCounter += 1;
      if (frameCounter % 3 === 0) {
        fullCanvas.width = v.videoWidth;
        fullCanvas.height = v.videoHeight;
        const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
        if (fullCtx) {
          fullCtx.drawImage(v, 0, 0, v.videoWidth, v.videoHeight);
          const fullHit = tryZxingDecode(reader, fullCanvas);
          if (fullHit && !stopped) {
            stop();
            opts.onDetected(fullHit);
            return;
          }
        }

        rotCanvas.width = roiCanvas.height;
        rotCanvas.height = roiCanvas.width;
        const rotCtx = rotCanvas.getContext('2d', { willReadFrequently: true });
        if (rotCtx) {
          rotCtx.save();
          rotCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
          rotCtx.rotate(Math.PI / 2);
          rotCtx.drawImage(roiCanvas, -roiCanvas.width / 2, -roiCanvas.height / 2);
          rotCtx.restore();
          const rotHit = tryZxingDecode(reader, rotCanvas);
          if (rotHit && !stopped) {
            stop();
            opts.onDetected(rotHit);
            return;
          }
        }
      }
    }

    if (!stopped) {
      timerId = window.setTimeout(scanTick, 140);
    }
  };

  timerId = window.setTimeout(scanTick, 150);
  return { stop, toggleTorch };
}

/**
 * Decodes a barcode from a still image file using native BarcodeDetector,
 * raw ZXing, contrast-stretched ZXing, and 90-degree rotation.
 */
export async function decodeBarcodeFromFile(file: File): Promise<string> {
  const reader = createZxingReader();
  const nativeDetector = getNativeDetector();
  const bitmap = await createImageBitmap(file);

  try {
    if (nativeDetector) {
      try {
        const hits = await nativeDetector.detect(bitmap);
        const hit = hits.find((h) => h.rawValue?.trim());
        if (hit?.rawValue) return hit.rawValue.trim();
      } catch {
        // Continue to ZXing passes.
      }
    }

    const canvas = document.createElement('canvas');
    const scale = bitmap.width < 900 ? Math.min(2, 900 / Math.max(1, bitmap.width)) : 1;
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas unavailable');

    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const direct = tryZxingDecode(reader, canvas);
    if (direct) return direct;

    stretchCanvasContrast(canvas);
    const stretched = tryZxingDecode(reader, canvas);
    if (stretched) return stretched;

    const rot = document.createElement('canvas');
    rot.width = canvas.height;
    rot.height = canvas.width;
    const rotCtx = rot.getContext('2d', { willReadFrequently: true });
    if (rotCtx) {
      rotCtx.translate(rot.width / 2, rot.height / 2);
      rotCtx.rotate(Math.PI / 2);
      rotCtx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
      const rotHit = tryZxingDecode(reader, rot);
      if (rotHit) return rotHit;
    }

    throw new Error('No barcode detected');
  } finally {
    bitmap.close();
  }
}
