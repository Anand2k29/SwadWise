import type { LookupResult } from '../types';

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
