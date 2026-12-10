import { createWorker } from 'tesseract.js';
import { preprocessLabelImage, reconstructOcrRows, type OcrBoxItem } from './ocrParser';

export type OcrEngineChoice = 'auto' | 'paddle' | 'tesseract';

export type OnDeviceOcrResult = {
  text: string;
  engineUsed: 'PaddleOCR PP-OCRv5 (ONNX/WASM)' | 'Tesseract.js (fallback)' | 'Tesseract.js';
  elapsedMs: number;
  lineCount: number;
  avgConfidence: number | null;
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

async function getPaddleOcr(): Promise<PaddleInstance> {
  if (!paddleSingletonPromise) {
    paddleSingletonPromise = (async () => {
      const { PaddleOCR } = await import('@paddleocr/paddleocr-js');
      const instance = await PaddleOCR.create({
        lang: 'en',
        ocrVersion: 'PP-OCRv5',
        worker: true,
        ortOptions: {
          backend: 'auto',
          wasmPaths: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/',
          simd: true,
        },
      });
      return instance as unknown as PaddleInstance;
    })().catch((err) => {
      paddleSingletonPromise = null;
      throw err;
    });
  }
  return paddleSingletonPromise;
}

async function runTesseractOcr(file: File): Promise<{ text: string; elapsedMs: number; confidence: number | null }> {
  const started = performance.now();
  const prepared = await preprocessLabelImage(file);
  const worker = await createWorker('eng');
  try {
    const { data } = await worker.recognize(prepared);
    return {
      text: data.text,
      elapsedMs: Math.round(performance.now() - started),
      confidence: typeof data.confidence === 'number' ? Math.round(data.confidence) : null,
    };
  } finally {
    await worker.terminate();
  }
}

/**
 * Runs the best available open-source on-device OCR engine.
 * Prefers official PaddleOCR PP-OCRv5 (ONNX/WASM) with spatial row reconstruction,
 * and falls back automatically to contrast-preprocessed Tesseract.js if needed.
 */
export async function runOnDeviceOcr(
  file: File,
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
    const results = await paddle.predict(file);
    const first = results[0];
    const items = first?.items ?? [];
    const text = reconstructOcrRows(items);
    const scores = items.map((i) => i.score).filter((s): s is number => typeof s === 'number');
    const avgConfidence = scores.length
      ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100)
      : null;

    if (!text.trim()) {
      throw new Error('PaddleOCR returned no text lines.');
    }

    return {
      text,
      engineUsed: 'PaddleOCR PP-OCRv5 (ONNX/WASM)',
      elapsedMs: Math.round(performance.now() - started),
      lineCount: items.length,
      avgConfidence,
    };
  } catch {
    const fallback = await runTesseractOcr(file);
    return {
      text: fallback.text,
      engineUsed: 'Tesseract.js (fallback)',
      elapsedMs: fallback.elapsedMs,
      lineCount: fallback.text.split('\n').filter((l) => l.trim()).length,
      avgConfidence: fallback.confidence,
    };
  }
}
