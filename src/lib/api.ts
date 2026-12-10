import type { LookupResult, NutritionFacts } from '../types';

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  timeoutLabel: string
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(`${timeoutLabel} timed out after ${Math.round(timeoutMs / 1000)}s.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupBarcode(code: string): Promise<LookupResult> {
  const cleaned = code.replace(/\s/g, '');
  if (!/^\d{8,14}$/.test(cleaned)) {
    throw new Error('Enter a valid 8–14 digit barcode.');
  }

  const res = await fetchWithTimeout(
    `/api/product/${encodeURIComponent(cleaned)}`,
    {},
    10_000,
    'Catalogue lookup'
  );
  const contentType = res.headers.get('content-type') || '';

  if (!contentType.includes('application/json')) {
    throw new Error('Worker API is not reachable on /api/*. Run "npm run cf:dev" for full lookup.');
  }

  const data = (await res.json()) as LookupResult & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Product lookup failed (HTTP ${res.status}).`);
  }

  return {
    product: data.product ?? null,
    match: data.match,
    notice: data.notice,
  };
}

export type WorkerAiExtractResponse = {
  available: boolean;
  provider?: string;
  notice?: string;
  draft?: {
    productName: string | null;
    brand: string | null;
    packSize?: string | null;
    ingredients: string[];
    allergens: string[];
    nutrition: NutritionFacts;
    rawText: string | null;
  };
};

export async function extractLabelWithWorkersAi(imageBase64: string): Promise<WorkerAiExtractResponse> {
  let res: Response;
  try {
    res = await fetchWithTimeout(
      '/api/ocr/extract',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ imageBase64 }),
      },
      14_000,
      'Cloud Vision AI'
    );
  } catch (err) {
    return {
      available: false,
      notice:
        err instanceof Error
          ? `${err.message} Switching to on-device OCR.`
          : 'Cloud Vision request failed. Switching to on-device OCR.',
    };
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return {
      available: false,
      notice: 'Cloudflare Worker API is not active on /api/*. Using on-device OCR.',
    };
  }

  const body = (await res.json()) as WorkerAiExtractResponse;
  if (!res.ok) {
    return {
      available: false,
      notice: body.notice || `Cloud Vision rejected request (HTTP ${res.status}). Using on-device OCR.`,
    };
  }

  return body;
}
