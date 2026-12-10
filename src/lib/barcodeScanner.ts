import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { drawFileToWhiteCanvas } from './imageUtils';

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
    const boosted = norm < 128 ? norm * 0.85 : Math.min(255, norm * 1.12);
    const val = Math.min(255, Math.max(0, Math.round(boosted)));
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
    data[i + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
}

/**
 * Applies Otsu global thresholding to convert uneven-lit pouch barcodes into pure binary black/white.
 */
function binarizeCanvasOtsu(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const srcCtx = canvas.getContext('2d', { willReadFrequently: true });
  const dstCtx = out.getContext('2d', { willReadFrequently: true });
  if (!srcCtx || !dstCtx) return canvas;

  const img = srcCtx.getImageData(0, 0, canvas.width, canvas.height);
  const data = img.data;
  const hist = new Uint32Array(256);
  const total = canvas.width * canvas.height;
  const gray = new Uint8ClampedArray(total);

  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const y = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    gray[p] = y;
    hist[y] += 1;
  }

  let sum = 0;
  for (let t = 0; t < 256; t += 1) sum += t * hist[t];

  let sumB = 0;
  let wB = 0;
  let maxVar = 0;
  let threshold = 128;

  for (let t = 0; t < 256; t += 1) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const betweenVar = wB * wF * (mB - mF) * (mB - mF);
    if (betweenVar > maxVar) {
      maxVar = betweenVar;
      threshold = t;
    }
  }

  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const bw = gray[p] > threshold ? 255 : 0;
    data[i] = bw;
    data[i + 1] = bw;
    data[i + 2] = bw;
    data[i + 3] = 255;
  }

  dstCtx.putImageData(img, 0, 0);
  return out;
}

function rotateCanvas90(source: HTMLCanvasElement): HTMLCanvasElement {
  const rot = document.createElement('canvas');
  rot.width = source.height;
  rot.height = source.width;
  const ctx = rot.getContext('2d', { willReadFrequently: true });
  if (!ctx) return source;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, rot.width, rot.height);
  ctx.translate(rot.width / 2, rot.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return rot;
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

async function decodeCanvasMultiPass(
  canvas: HTMLCanvasElement,
  reader: BrowserMultiFormatReader,
  nativeDetector: NativeBarcodeDetector | null
): Promise<string | null> {
  if (nativeDetector) {
    try {
      const hits = await nativeDetector.detect(canvas);
      const hit = hits.find((h) => h.rawValue && /^\d{8,14}$/.test(h.rawValue.trim()));
      if (hit?.rawValue) return hit.rawValue.trim();
    } catch {
      // Continue to ZXing passes.
    }
  }

  const direct = tryZxingDecode(reader, canvas);
  if (direct) return direct;

  const stretched = document.createElement('canvas');
  stretched.width = canvas.width;
  stretched.height = canvas.height;
  stretched.getContext('2d', { willReadFrequently: true })?.drawImage(canvas, 0, 0);
  stretchCanvasContrast(stretched);
  const stretchedHit = tryZxingDecode(reader, stretched);
  if (stretchedHit) return stretchedHit;

  const binary = binarizeCanvasOtsu(canvas);
  const binaryHit = tryZxingDecode(reader, binary);
  if (binaryHit) return binaryHit;

  const rotated = rotateCanvas90(stretched);
  const rotatedHit = tryZxingDecode(reader, rotated);
  if (rotatedHit) return rotatedHit;

  const rotatedBinary = rotateCanvas90(binary);
  return tryZxingDecode(reader, rotatedBinary);
}

export type CameraScannerHandle = {
  stop: () => void;
  toggleTorch: (on: boolean) => Promise<boolean>;
  captureFrameBlob: () => Promise<Blob | null>;
  deepScanCurrentFrame: () => Promise<string | null>;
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
 * 3. Multi-pass ZXing decoding (ROI + contrast stretch + Otsu binary + 90-deg rotation)
 * 4. On-demand snapshot capture & deep scan for fixed-focus webcams
 */
export async function startEnhancedCameraScanner(
  opts: CameraStartOptions
): Promise<CameraScannerHandle> {
  const noopHandle: CameraScannerHandle = {
    stop: () => undefined,
    toggleTorch: async () => false,
    captureFrameBlob: async () => null,
    deepScanCurrentFrame: async () => null,
  };

  if (!navigator.mediaDevices?.getUserMedia) {
    opts.onError('Camera API is unavailable in this browser context. Use HTTPS or localhost.');
    return noopHandle;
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
      'Camera permission denied or device unavailable. Allow camera access or upload a photo below.'
    );
    return noopHandle;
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

  const captureFrameBlob = async (): Promise<Blob | null> => {
    const v = opts.video;
    if (!v.videoWidth || !v.videoHeight) return null;
    fullCanvas.width = v.videoWidth;
    fullCanvas.height = v.videoHeight;
    const ctx = fullCanvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(v, 0, 0, v.videoWidth, v.videoHeight);
    return new Promise((resolve) => fullCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92));
  };

  const deepScanCurrentFrame = async (): Promise<string | null> => {
    const v = opts.video;
    if (!v.videoWidth || !v.videoHeight) return null;
    fullCanvas.width = v.videoWidth;
    fullCanvas.height = v.videoHeight;
    const ctx = fullCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(v, 0, 0, v.videoWidth, v.videoHeight);

    const fullHit = await decodeCanvasMultiPass(fullCanvas, reader, nativeDetector);
    if (fullHit) return fullHit;

    // Also try cropped center ROI scaled 1.5x for small barcodes
    const roiW = Math.round(v.videoWidth * 0.72);
    const roiH = Math.round(v.videoHeight * 0.76);
    const roiX = Math.round((v.videoWidth - roiW) / 2);
    const roiY = Math.round((v.videoHeight - roiH) / 2);
    roiCanvas.width = Math.round(roiW * 1.5);
    roiCanvas.height = Math.round(roiH * 1.5);
    const roiCtx = roiCanvas.getContext('2d', { willReadFrequently: true });
    if (roiCtx) {
      roiCtx.drawImage(v, roiX, roiY, roiW, roiH, 0, 0, roiCanvas.width, roiCanvas.height);
      const roiHit = await decodeCanvasMultiPass(roiCanvas, reader, nativeDetector);
      if (roiHit) return roiHit;
    }
    return null;
  };

  const scanTick = async () => {
    if (stopped) return;
    const v = opts.video;

    if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
      if (!reportedRes) {
        reportedRes = true;
        opts.onResolution?.(`${v.videoWidth}×${v.videoHeight}`, torchSupported);
      }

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

      frameCounter += 1;
      if (frameCounter % 3 === 0) {
        fullCanvas.width = v.videoWidth;
        fullCanvas.height = v.videoHeight;
        const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
        if (fullCtx) {
          fullCtx.drawImage(v, 0, 0, v.videoWidth, v.videoHeight);
          const hit = await decodeCanvasMultiPass(fullCanvas, reader, null);
          if (hit && !stopped) {
            stop();
            opts.onDetected(hit);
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
  return { stop, toggleTorch, captureFrameBlob, deepScanCurrentFrame };
}

/**
 * Decodes a barcode from ANY uploaded image file (SVG, PNG, JPG, WEBP)
 * using white-padded canvas rendering, native BarcodeDetector, contrast stretch,
 * Otsu binarization, and 90-degree rotation.
 */
export async function decodeBarcodeFromFile(file: File): Promise<string> {
  const reader = createZxingReader();
  const nativeDetector = getNativeDetector();
  const canvas = await drawFileToWhiteCanvas(file, {
    minWidth: 1000,
    maxWidth: 2000,
    padding: 48,
  });

  const hit = await decodeCanvasMultiPass(canvas, reader, nativeDetector);
  if (hit) return hit;

  // Try bottom-half & center-crop upscaled 1.5x in case barcode is a small corner of a large pouch photo
  const halfH = Math.round(canvas.height * 0.55);
  const subCanvas = document.createElement('canvas');
  subCanvas.width = canvas.width;
  subCanvas.height = halfH;
  const subCtx = subCanvas.getContext('2d', { willReadFrequently: true });
  if (subCtx) {
    subCtx.fillStyle = '#ffffff';
    subCtx.fillRect(0, 0, subCanvas.width, subCanvas.height);
    subCtx.drawImage(
      canvas,
      0,
      Math.round(canvas.height * 0.45),
      canvas.width,
      halfH,
      0,
      0,
      subCanvas.width,
      subCanvas.height
    );
    const subHit = await decodeCanvasMultiPass(subCanvas, reader, nativeDetector);
    if (subHit) return subHit;
  }

  throw new Error('No barcode detected in image.');
}
