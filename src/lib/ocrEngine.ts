import { createWorker } from 'tesseract.js';
import { drawFileToWhiteCanvas } from './imageUtils';
import { preprocessLabelImage, reconstructOcrRows, type OcrBoxItem } from './ocrParser';

export type OcrEngineChoice = 'auto' | 'paddle' | 'tesseract';

export type OnDeviceOcrResult = {
  text: string;
  engineUsed: 'PaddleOCR PP-OCRv5 (ONNX/WASM)' | 'Tesseract.js (fallback)' | 'Tesseract.js';
  elapsedMs: number;
  lineCount: number;
  avgConfidence: number | null;
  fallbackReason?: string;
};

type PaddleInstance = {
  predict: (input: unknown) => Promise<
    Array<{
      items: OcrBoxItem[];
      metrics?: { totalMs?: number };
    }>
  >;
};

let paddleSingletonPromise: Promise<PaddleInstance> | null = null;
let paddleSessionDisabled = false;
let paddleDisableReason = '';

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = setTimeout(() => reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`)), ms);
    promise.then(
      (v) => {
        clearTimeout(id);
        resolve(v);
      },
      (err) => {
        clearTimeout(id);
        reject(err);
      }
    );
  });
}

async function getPaddleOcr(): Promise<PaddleInstance> {
  if (paddleSessionDisabled) {
    throw new Error(paddleDisableReason || 'PaddleOCR unavailable this session');
  }
  if (!paddleSingletonPromise) {
    paddleSingletonPromise = (async () => {
      const { PaddleOCR } = await import('@paddleocr/paddleocr-js');
      // Use numThreads: 1 so WASM works without COOP/COEP headers on Workers Static Assets,
      // and cap init at 8s so slow/blocked CDN requests fail over quickly to Tesseract.
      const instance = await withTimeout(
        PaddleOCR.create({
          lang: 'en',
          ocrVersion: 'PP-OCRv5',
          worker: true,
          ortOptions: {
            backend: 'wasm',
            wasmPaths: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.24.3/dist/',
            simd: true,
            numThreads: 1,
          },
        }),
        8_000,
        'PaddleOCR init'
      );
      return instance as unknown as PaddleInstance;
    })().catch((err) => {
      paddleSingletonPromise = null;
      paddleSessionDisabled = true;
      paddleDisableReason = err instanceof Error ? err.message : 'PaddleOCR init failed';
      throw err;
    });
  }
  return paddleSingletonPromise;
}

/**
 * Quietly pre-warms PaddleOCR WASM in the background when the user enters Label X-Ray,
 * avoiding a multi-second cold-start delay on their first photo upload.
 */
export function warmupPaddleOcr(): void {
  if (paddleSessionDisabled || paddleSingletonPromise || typeof window === 'undefined') return;
  getPaddleOcr().catch(() => {
    // Background warmup failure is handled cleanly by fallback logic on actual scan.
  });
}

async function runTesseractOcr(
  file: File | Blob
): Promise<{ text: string; elapsedMs: number; confidence: number | null }> {
  const started = performance.now();
  const prepared = await preprocessLabelImage(file);
  const worker = await withTimeout(createWorker('eng'), 12_000, 'Tesseract worker init');
  try {
    const { data } = await withTimeout(worker.recognize(prepared), 15_000, 'Tesseract OCR');
    return {
      text: data.text,
      elapsedMs: Math.round(performance.now() - started),
      confidence: typeof data.confidence === 'number' ? Math.round(data.confidence) : null,
    };
  } finally {
    await worker.terminate().catch(() => undefined);
  }
}

/**
 * Runs the best available open-source on-device OCR engine.
 * Tries PaddleOCR PP-OCRv5 (8s init / 9s predict timeout, single-thread WASM),
 * then falls back cleanly to contrast-preprocessed Tesseract.js.
 */
export async function runOnDeviceOcr(
  file: File | Blob,
  preferred: OcrEngineChoice = 'auto'
): Promise<OnDeviceOcrResult> {
  if (preferred === 'tesseract') {
    const res = await runTesseractOcr(file);
    return {
      text: res.text,
      engineUsed: 'Tesseract.js',
      elapsedMs: res.elapsedMs,
      lineCount: res.text.split('\n').filter((l) => l.trim()).length,
      avgConfidence: res.confidence,
    };
  }

  try {
    const started = performance.now();
    const paddle = await getPaddleOcr();
    const canvas = await drawFileToWhiteCanvas(file, {
      minWidth: 1000,
      maxWidth: 1800,
      padding: 8,
    });
    const results = await withTimeout(paddle.predict(canvas), 9_000, 'PaddleOCR predict');
    const first = results[0];
    const items = first?.items ?? [];
    const text = reconstructOcrRows(items);
    const scores = items.map((i) => i.score).filter((s): s is number => typeof s === 'number');
    const avgConfidence = scores.length
      ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100)
      : null;

    if (!text.trim()) {
      throw new Error('PaddleOCR detected 0 text lines.');
    }

    return {
      text,
      engineUsed: 'PaddleOCR PP-OCRv5 (ONNX/WASM)',
      elapsedMs: Math.round(performance.now() - started),
      lineCount: items.length,
      avgConfidence,
    };
  } catch (err) {
    const fallbackReason = err instanceof Error ? err.message : 'PaddleOCR failed';
    const fallback = await runTesseractOcr(file);
    return {
      text: fallback.text,
      engineUsed: 'Tesseract.js (fallback)',
      elapsedMs: fallback.elapsedMs,
      lineCount: fallback.text.split('\n').filter((l) => l.trim()).length,
      avgConfidence: fallback.confidence,
      fallbackReason,
    };
  }
}
