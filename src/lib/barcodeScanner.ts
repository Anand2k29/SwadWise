import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  GlobalHistogramBinarizer,
  HybridBinarizer,
  InvertedLuminanceSource,
  MultiFormatReader,
  PlanarYUVLuminanceSource,
} from '@zxing/library';
import { drawFileToWhiteCanvas } from './imageUtils';

type NativeBarcodeDetector = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
};

type NativeBarcodeDetectorConstructor = new (options?: {
  formats?: string[];
}) => NativeBarcodeDetector;

function createZxingHints(): Map<DecodeHintType, unknown> {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.EAN_13,
    BarcodeFormat.EAN_8,
    BarcodeFormat.UPC_A,
    BarcodeFormat.UPC_E,
    BarcodeFormat.CODE_128,
  ]);
  return hints;
}

function createCoreReader(): MultiFormatReader {
  const reader = new MultiFormatReader();
  reader.setHints(createZxingHints());
  return reader;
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

export function normalizeDecodedBarcode(raw: string): string | null {
  const trimmed = raw.trim().replace(/\s+/g, '');
  if (/^\d{8,14}$/.test(trimmed)) return trimmed;
  if (/^[A-Za-z0-9\-_.]{6,24}$/.test(trimmed)) return trimmed;
  return null;
}

function rgbaToGrayscale(rgba: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const total = width * height;
  const gray = new Uint8ClampedArray(total);
  for (let i = 0, p = 0; p < total; i += 4, p += 1) {
    gray[p] = Math.round(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
  }
  return gray;
}

function stretchLuminanceContrast(gray: Uint8ClampedArray): Uint8ClampedArray {
  let minLum = 255;
  let maxLum = 0;
  for (let p = 0; p < gray.length; p += 1) {
    const y = gray[p];
    if (y < minLum) minLum = y;
    if (y > maxLum) maxLum = y;
  }
  const range = Math.max(1, maxLum - minLum);
  const out = new Uint8ClampedArray(gray.length);
  for (let p = 0; p < gray.length; p += 1) {
    const norm = ((gray[p] - minLum) / range) * 255;
    const boosted = norm < 128 ? norm * 0.85 : Math.min(255, norm * 1.12);
    out[p] = Math.min(255, Math.max(0, Math.round(boosted)));
  }
  return out;
}

function binarizeLuminanceOtsu(gray: Uint8ClampedArray): Uint8ClampedArray {
  const total = gray.length;
  const hist = new Uint32Array(256);
  let sum = 0;
  for (let p = 0; p < total; p += 1) {
    const y = gray[p];
    hist[y] += 1;
    sum += y;
  }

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

  const out = new Uint8ClampedArray(total);
  for (let p = 0; p < total; p += 1) {
    out[p] = gray[p] > threshold ? 255 : 0;
  }
  return out;
}

function rotateGrayscale90(gray: Uint8ClampedArray, width: number, height: number): {
  data: Uint8ClampedArray;
  width: number;
  height: number;
} {
  const out = new Uint8ClampedArray(width * height);
  const newW = height;
  const newH = width;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dstX = height - 1 - y;
      const dstY = x;
      out[dstY * newW + dstX] = gray[y * width + x];
    }
  }
  return { data: out, width: newW, height: newH };
}

function tryDecodeLuminanceWithReader(
  reader: MultiFormatReader,
  gray: Uint8ClampedArray,
  width: number,
  height: number,
  includeInverted = false
): string | null {
  const source = new PlanarYUVLuminanceSource(gray, width, height, 0, 0, width, height, false);
  for (const binarizer of [new GlobalHistogramBinarizer(source), new HybridBinarizer(source)]) {
    try {
      const result = reader.decodeWithState(new BinaryBitmap(binarizer));
      const normalized = result?.getText() ? normalizeDecodedBarcode(result.getText()) : null;
      if (normalized) return normalized;
    } catch {
      // Try next pass.
    }
  }
  if (includeInverted) {
    try {
      const inv = new InvertedLuminanceSource(source);
      const result = reader.decodeWithState(new BinaryBitmap(new GlobalHistogramBinarizer(inv)));
      const normalized = result?.getText() ? normalizeDecodedBarcode(result.getText()) : null;
      if (normalized) return normalized;
    } catch {
      // Ignore miss.
    }
  }
  return null;
}

/**
 * Pure pixel-level multi-pass barcode decoder shared by live video frames, image uploads,
 * and automated Node regression tests.
 */
export function decodeBarcodeFromLuminance(
  gray: Uint8ClampedArray,
  width: number,
  height: number,
  opts?: { thorough?: boolean; reader?: MultiFormatReader }
): string | null {
  if (width < 16 || height < 16 || gray.length < width * height) return null;
  const reader = opts?.reader ?? createCoreReader();

  // Pass 1: Direct grayscale (GlobalHistogram + Hybrid)
  const direct = tryDecodeLuminanceWithReader(reader, gray, width, height, Boolean(opts?.thorough));
  if (direct) return direct;

  // Pass 2: Linear contrast stretch
  const stretched = stretchLuminanceContrast(gray);
  const stretchedHit = tryDecodeLuminanceWithReader(reader, stretched, width, height);
  if (stretchedHit) return stretchedHit;

  if (!opts?.thorough) {
    // Fast 90-deg rotated stretched check for vertical packet holds in live camera
    const rotFast = rotateGrayscale90(stretched, width, height);
    return tryDecodeLuminanceWithReader(reader, rotFast.data, rotFast.width, rotFast.height);
  }

  // Pass 3: Otsu thresholding (uneven glare / curved packs)
  const binary = binarizeLuminanceOtsu(gray);
  const binaryHit = tryDecodeLuminanceWithReader(reader, binary, width, height);
  if (binaryHit) return binaryHit;

  // Pass 4 & 5: 90-degree rotated contrast & Otsu
  const rotStretched = rotateGrayscale90(stretched, width, height);
  const rotStretchedHit = tryDecodeLuminanceWithReader(
    reader,
    rotStretched.data,
    rotStretched.width,
    rotStretched.height
  );
  if (rotStretchedHit) return rotStretchedHit;

  const rotBinary = rotateGrayscale90(binary, width, height);
  return tryDecodeLuminanceWithReader(
    reader,
    rotBinary.data,
    rotBinary.width,
    rotBinary.height
  );
}

export function decodeBarcodeFromRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts?: { thorough?: boolean; reader?: MultiFormatReader }
): string | null {
  const gray = rgbaToGrayscale(rgba, width, height);
  return decodeBarcodeFromLuminance(gray, width, height, opts);
}

async function decodeCanvasMultiPass(
  canvas: HTMLCanvasElement,
  reader: MultiFormatReader,
  nativeDetector: NativeBarcodeDetector | null,
  thorough = true
): Promise<string | null> {
  if (nativeDetector) {
    try {
      const hits = await nativeDetector.detect(canvas);
      const hit = hits
        .map((h) => (h.rawValue ? normalizeDecodedBarcode(h.rawValue) : null))
        .find((val): val is string => Boolean(val));
      if (hit) return hit;
    } catch {
      // Continue to ZXing pixel passes.
    }
  }

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || canvas.width < 16 || canvas.height < 16) return null;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return decodeBarcodeFromRgba(imgData.data, canvas.width, canvas.height, {
    thorough,
    reader,
  });
}

export type CameraDeviceSummary = {
  deviceId: string;
  label: string;
};

export type CameraScannerHandle = {
  stop: () => void;
  toggleTorch: (on: boolean) => Promise<boolean>;
  captureFrameBlob: () => Promise<Blob | null>;
  deepScanCurrentFrame: () => Promise<string | null>;
};

export type CameraStartOptions = {
  video: HTMLVideoElement;
  deviceId?: string;
  signal?: AbortSignal;
  onResolution?: (label: string, torchSupported: boolean) => void;
  onDevicesReady?: (devices: CameraDeviceSummary[], activeDeviceId?: string) => void;
  onDetected: (code: string) => void;
  onError: (message: string) => void;
};

let pendingCameraLock: Promise<void> = Promise.resolve();

function formatCameraError(err: unknown): string {
  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return 'Mobile camera requires HTTPS (or localhost). Open the https:// deployment URL or use image upload below.';
  }
  const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Camera permission was denied. Allow camera access in browser site settings, or use "Scan image" / manual entry below.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No camera found on this device. Upload a barcode photo or enter the digits manually below.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Camera is currently busy in another app or tab. Close other camera apps and tap Open camera again.';
  }
  return 'Could not start camera preview. Ensure HTTPS is enabled, or upload a barcode photo below.';
}

async function acquireStreamWithFallback(deviceId?: string): Promise<MediaStream> {
  const candidates: MediaStreamConstraints[] = deviceId
    ? [
        {
          video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        },
        { video: { deviceId: { exact: deviceId } }, audio: false },
      ]
    : [
        {
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        },
        { video: { facingMode: 'environment' }, audio: false },
        { video: true, audio: false },
      ];

  let lastErr: unknown;
  for (const constraints of candidates) {
    try {
      return await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err) {
      lastErr = err;
      const errName = err instanceof DOMException ? err.name : '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        throw err;
      }
    }
  }
  throw lastErr ?? new Error('Unable to acquire camera stream.');
}

function rankRearFirst(devices: MediaDeviceInfo[]): MediaDeviceInfo[] {
  const score = (label: string) => {
    const l = label.toLowerCase();
    if (/back|rear|environment|world|main/.test(l) && !/wide|ultra|macro|tele/.test(l)) return 0;
    if (/back|rear|environment/.test(l)) return 1;
    if (/front|user|selfie|facetime/.test(l)) return 3;
    return 2;
  };
  return [...devices].sort((a, b) => score(a.label || '') - score(b.label || ''));
}

/**
 * Starts a mobile-safe HD camera barcode scanner:
 * - Serializes getUserMedia calls so StrictMode/quick toggles never collide on Android Camera2 HAL
 * - Uses progressive constraints starting with facingMode: 'environment' (never forces front camera)
 * - Cleans up streams immediately on AbortSignal / stop()
 * - Prevents duplicate detections with an atomic lock and avoids CPU-bound frame stalls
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

  if (opts.signal?.aborted) return noopHandle;

  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    opts.onError(
      'Mobile browser camera requires HTTPS (or localhost). Open the https:// site or upload a barcode image below.'
    );
    return noopHandle;
  }

  if (!navigator.mediaDevices?.getUserMedia) {
    opts.onError('Camera API is unavailable in this browser. Upload a barcode image or enter digits below.');
    return noopHandle;
  }

  // Wait for any prior camera teardown/open in flight so Android doesn't throw NotReadableError.
  let releaseLock!: () => void;
  const previousLock = pendingCameraLock;
  pendingCameraLock = new Promise<void>((res) => {
    releaseLock = res;
  });
  await previousLock;

  let stream: MediaStream;
  try {
    if (opts.signal?.aborted) {
      releaseLock();
      return noopHandle;
    }
    stream = await acquireStreamWithFallback(opts.deviceId);
  } catch (err) {
    releaseLock();
    if (!opts.signal?.aborted) {
      opts.onError(formatCameraError(err));
    }
    return noopHandle;
  }
  releaseLock();

  if (opts.signal?.aborted) {
    stream.getTracks().forEach((t) => t.stop());
    return noopHandle;
  }

  const reader = createCoreReader();
  const nativeDetector = getNativeDetector();
  const track = stream.getVideoTracks()[0];

  if (track) {
    try {
      await track.applyConstraints({
        advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
      });
    } catch {
      // Ignore fixed-focus cameras cleanly.
    }
  }

  opts.video.setAttribute('playsinline', 'true');
  opts.video.muted = true;
  opts.video.autoplay = true;
  opts.video.srcObject = stream;
  await opts.video.play().catch(() => undefined);

  const trackSettings = track?.getSettings?.();
  const activeDeviceId = trackSettings?.deviceId;

  if (navigator.mediaDevices?.enumerateDevices) {
    navigator.mediaDevices
      .enumerateDevices()
      .then((all) => {
        if (opts.signal?.aborted) return;
        const vids = rankRearFirst(all.filter((d) => d.kind === 'videoinput' && d.deviceId));
        opts.onDevicesReady?.(
          vids.map((d, idx) => ({
            deviceId: d.deviceId,
            label: d.label || `Camera ${idx + 1}`,
          })),
          activeDeviceId
        );
      })
      .catch(() => undefined);
  }

  const torchSupported = Boolean(
    track &&
      typeof track.getCapabilities === 'function' &&
      'torch' in (track.getCapabilities() as Record<string, unknown>)
  );

  const fullCanvas = document.createElement('canvas');
  const roiCanvas = document.createElement('canvas');

  let stopped = false;
  let hasDetected = false;
  let scanningFrame = false;
  let frameCounter = 0;
  let timerId: number | undefined;
  let reportedRes = false;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timerId !== undefined) window.clearTimeout(timerId);
    stream.getTracks().forEach((t) => t.stop());
    if (opts.video.srcObject === stream) {
      opts.video.srcObject = null;
    }
  };

  opts.signal?.addEventListener('abort', stop, { once: true });

  const emitDetected = (code: string) => {
    if (stopped || hasDetected) return;
    hasDetected = true;
    stop();
    opts.onDetected(code);
  };

  const toggleTorch = async (on: boolean): Promise<boolean> => {
    if (!track || !torchSupported || stopped) return false;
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
    if (stopped || !v.videoWidth || !v.videoHeight) return null;
    fullCanvas.width = v.videoWidth;
    fullCanvas.height = v.videoHeight;
    const ctx = fullCanvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(v, 0, 0, v.videoWidth, v.videoHeight);
    return new Promise((resolve) => fullCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92));
  };

  const deepScanCurrentFrame = async (): Promise<string | null> => {
    const v = opts.video;
    if (stopped || !v.videoWidth || !v.videoHeight) return null;
    const scale = v.videoWidth > 1400 ? 1400 / v.videoWidth : 1;
    fullCanvas.width = Math.round(v.videoWidth * scale);
    fullCanvas.height = Math.round(v.videoHeight * scale);
    const ctx = fullCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(v, 0, 0, fullCanvas.width, fullCanvas.height);

    const fullHit = await decodeCanvasMultiPass(fullCanvas, reader, nativeDetector, true);
    if (fullHit) return fullHit;

    // Upscaled center ROI strip for small/curved pouch barcodes
    const roiW = Math.round(v.videoWidth * 0.78);
    const roiH = Math.round(v.videoHeight * 0.65);
    const roiX = Math.round((v.videoWidth - roiW) / 2);
    const roiY = Math.round((v.videoHeight - roiH) / 2);
    const roiScale = Math.min(1.5, 1100 / Math.max(1, roiW));
    roiCanvas.width = Math.round(roiW * roiScale);
    roiCanvas.height = Math.round(roiH * roiScale);
    const roiCtx = roiCanvas.getContext('2d', { willReadFrequently: true });
    if (roiCtx) {
      roiCtx.drawImage(v, roiX, roiY, roiW, roiH, 0, 0, roiCanvas.width, roiCanvas.height);
      return decodeCanvasMultiPass(roiCanvas, reader, nativeDetector, true);
    }
    return null;
  };

  const scanTick = async () => {
    if (stopped || hasDetected || scanningFrame) return;
    scanningFrame = true;
    try {
      const v = opts.video;
      if (v.readyState >= 2 && v.videoWidth > 0 && v.videoHeight > 0) {
        if (!reportedRes) {
          reportedRes = true;
          opts.onResolution?.(`${v.videoWidth}×${v.videoHeight}`, torchSupported);
        }

        if (nativeDetector) {
          try {
            const hits = await nativeDetector.detect(v);
            const hit = hits
              .map((h) => (h.rawValue ? normalizeDecodedBarcode(h.rawValue) : null))
              .find((val): val is string => Boolean(val));
            if (hit) {
              emitDetected(hit);
              return;
            }
          } catch {
            // Fall through to ZXing passes.
          }
        }

        frameCounter += 1;
        // If native BarcodeDetector is missing, run ZXing on every tick; otherwise every 2nd tick to keep autofocus smooth.
        const runZxingThisTick = !nativeDetector || frameCounter % 2 === 0;
        if (runZxingThisTick && !stopped && !hasDetected) {
          const roiW = Math.max(240, Math.round(v.videoWidth * 0.82));
          const roiH = Math.max(180, Math.round(v.videoHeight * 0.64));
          const roiX = Math.round((v.videoWidth - roiW) / 2);
          const roiY = Math.round((v.videoHeight - roiH) / 2);
          const capScale = roiW > 960 ? 960 / roiW : 1;
          roiCanvas.width = Math.round(roiW * capScale);
          roiCanvas.height = Math.round(roiH * capScale);
          const roiCtx = roiCanvas.getContext('2d', { willReadFrequently: true });
          if (roiCtx) {
            roiCtx.drawImage(v, roiX, roiY, roiW, roiH, 0, 0, roiCanvas.width, roiCanvas.height);
            const roiHit = await decodeCanvasMultiPass(roiCanvas, reader, null, false);
            if (roiHit) {
              emitDetected(roiHit);
              return;
            }
          }
        }

        // Every 5th tick check the scaled full frame (handles off-center horizontal or vertical codes on portrait screens).
        if (frameCounter % 5 === 0 && !stopped && !hasDetected) {
          const fullScale = v.videoWidth > 1024 ? 1024 / v.videoWidth : 1;
          fullCanvas.width = Math.round(v.videoWidth * fullScale);
          fullCanvas.height = Math.round(v.videoHeight * fullScale);
          const fullCtx = fullCanvas.getContext('2d', { willReadFrequently: true });
          if (fullCtx) {
            fullCtx.drawImage(v, 0, 0, fullCanvas.width, fullCanvas.height);
            const fullHit = await decodeCanvasMultiPass(fullCanvas, reader, null, true);
            if (fullHit) {
              emitDetected(fullHit);
              return;
            }
          }
        }
      }
    } finally {
      scanningFrame = false;
      if (!stopped && !hasDetected) {
        timerId = window.setTimeout(scanTick, nativeDetector ? 160 : 180);
      }
    }
  };

  timerId = window.setTimeout(scanTick, 180);
  return { stop, toggleTorch, captureFrameBlob, deepScanCurrentFrame };
}

function cropCanvas(
  source: HTMLCanvasElement,
  sxRatio: number,
  syRatio: number,
  swRatio: number,
  shRatio: number
): HTMLCanvasElement {
  const out = document.createElement('canvas');
  const sx = Math.round(source.width * sxRatio);
  const sy = Math.round(source.height * syRatio);
  const sw = Math.max(16, Math.round(source.width * swRatio));
  const sh = Math.max(16, Math.round(source.height * shRatio));
  out.width = sw;
  out.height = sh;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sw, sh);
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
  }
  return out;
}

/**
 * Decodes a barcode from ANY uploaded image file (SVG, PNG, JPG, WEBP)
 * using white-padded canvas rendering, native BarcodeDetector, contrast stretch,
 * Otsu binarization, inverted pass, and 90-degree rotation across full & cropped bands.
 */
export async function decodeBarcodeFromFile(file: File): Promise<string> {
  const reader = createCoreReader();
  const nativeDetector = getNativeDetector();
  const canvas = await drawFileToWhiteCanvas(file, {
    minWidth: 1000,
    maxWidth: 1800,
    padding: 48,
  });

  const fullHit = await decodeCanvasMultiPass(canvas, reader, nativeDetector, true);
  if (fullHit) return fullHit;

  // Try center horizontal band, bottom half, and top half for full-packet mobile photos
  const bands: Array<[number, number, number, number]> = [
    [0, 0.25, 1, 0.5],
    [0, 0.45, 1, 0.55],
    [0, 0, 1, 0.55],
  ];
  for (const [x, y, w, h] of bands) {
    const sub = cropCanvas(canvas, x, y, w, h);
    const subHit = await decodeCanvasMultiPass(sub, reader, nativeDetector, true);
    if (subHit) return subHit;
  }

  throw new Error('No barcode detected in image.');
}
