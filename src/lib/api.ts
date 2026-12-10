import type { LookupResult, NutritionFacts } from '../types';

export async function lookupBarcode(code: string): Promise<LookupResult> {
  const cleaned = code.replace(/\s/g, '');
  const res = await fetch(`/api/product/${encodeURIComponent(cleaned)}`);
  const contentType = res.headers.get('content-type') || '';

  if (!contentType.includes('application/json')) {
    throw new Error('Worker API is not reachable on /api/*. Run "npm run cf:dev" for full lookup.');
  }

  const data = (await res.json()) as LookupResult & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'Product lookup failed.');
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
  const res = await fetch('/api/ocr/extract', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ imageBase64 }),
  });

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return {
      available: false,
      notice: 'Cloudflare Worker API is not active on /api/*. Using on-device OCR.',
    };
  }

  return (await res.json()) as WorkerAiExtractResponse;
}
