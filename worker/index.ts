import { demoProducts } from '../src/data/products';

interface WorkersAiBinding {
  run: (model: string, input: Record<string, unknown>) => Promise<unknown>;
}

interface Env {
  ASSETS: { fetch: (request: Request) => Promise<Response> };
  AI?: WorkersAiBinding;
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
    },
  });

const numOrNull = (x: unknown): number | null => {
  if (x === undefined || x === null || x === '') return null;
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

function decodeBase64Bytes(base64: string): number[] {
  const clean = base64.replace(/^data:[^;]+;base64,/, '').trim();
  const binary = atob(clean);
  const bytes = new Array<number>(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'access-control-allow-origin': '*',
          'access-control-allow-methods': 'GET,POST,OPTIONS',
          'access-control-allow-headers': 'content-type',
        },
      });
    }

    if (url.pathname === '/api/health') {
      return json({
        ok: true,
        app: 'Swadwise prototype',
        version: '0.1.0',
        workersAiBound: Boolean(env.AI),
        time: new Date().toISOString(),
      });
    }

    if (url.pathname === '/api/ocr/extract' && request.method === 'POST') {
      if (!env.AI) {
        return json({
          available: false,
          notice: 'Cloudflare Workers AI binding is unavailable in this environment. Use on-device PaddleOCR/Tesseract.',
        });
      }

      try {
        const body = (await request.json()) as { imageBase64?: string };
        const rawB64 = body?.imageBase64 || '';
        if (!rawB64 || rawB64.length > 3_200_000) {
          return json({
            available: false,
            notice: 'Image payload missing or too large (max ~2.2 MB encoded).',
          }, 400);
        }

        const imageBytes = decodeBase64Bytes(rawB64);
        const schema = {
          type: 'object',
          properties: {
            productName: { type: ['string', 'null'] },
            brand: { type: ['string', 'null'] },
            ingredients: { type: 'array', items: { type: 'string' } },
            allergens: { type: 'array', items: { type: 'string' } },
            energyKcalPer100g: { type: ['number', 'null'] },
            sugarGPer100g: { type: ['number', 'null'] },
            satFatGPer100g: { type: ['number', 'null'] },
            sodiumMgPer100g: { type: ['number', 'null'] },
            fibreGPer100g: { type: ['number', 'null'] },
            proteinGPer100g: { type: ['number', 'null'] },
            rawText: { type: ['string', 'null'] },
          },
          required: ['ingredients', 'allergens'],
        };

        const aiResult = (await env.AI.run('@cf/meta/llama-3.2-11b-vision-instruct', {
          prompt:
            'Transcribe ONLY what is clearly printed on this packaged food label. Return JSON matching the schema. If any nutrition number, ingredient, or name is unreadable, missing, or only per-serving without per-100g/100ml, set that field to null. NEVER guess or invent values.',
          image: imageBytes,
          response_format: {
            type: 'json_schema',
            json_schema: schema,
          },
        })) as { response?: unknown } | Record<string, unknown>;

        const parsed =
          typeof (aiResult as { response?: unknown })?.response === 'string'
            ? (JSON.parse((aiResult as { response: string }).response) as Record<string, unknown>)
            : (((aiResult as { response?: unknown })?.response ?? aiResult) as Record<string, unknown>);

        return json({
          available: true,
          draft: {
            productName: typeof parsed.productName === 'string' ? parsed.productName : null,
            brand: typeof parsed.brand === 'string' ? parsed.brand : null,
            ingredients: Array.isArray(parsed.ingredients)
              ? parsed.ingredients.map((s) => String(s).trim()).filter(Boolean)
              : [],
            allergens: Array.isArray(parsed.allergens)
              ? parsed.allergens.map((s) => String(s).trim()).filter(Boolean)
              : [],
            nutrition: {
              energy: numOrNull(parsed.energyKcalPer100g),
              sugar: numOrNull(parsed.sugarGPer100g),
              satFat: numOrNull(parsed.satFatGPer100g),
              sodium: numOrNull(parsed.sodiumMgPer100g),
              fibre: numOrNull(parsed.fibreGPer100g),
              protein: numOrNull(parsed.proteinGPer100g),
            },
            rawText: typeof parsed.rawText === 'string' ? parsed.rawText : null,
          },
        });
      } catch {
        return json({
          available: false,
          notice: 'Workers AI extraction could not complete. Falling back to on-device OCR.',
        });
      }
    }

    if (url.pathname.startsWith('/api/product/')) {
      const barcode = decodeURIComponent(url.pathname.split('/').pop() || '').replace(/\s/g, '');
      if (!/^\d{8,14}$/.test(barcode)) {
        return json({ error: 'Enter a valid 8–14 digit barcode.' }, 400);
      }

      const local = demoProducts.find((p) => p.barcode === barcode);
      if (local) {
        return json({
          product: { ...local, matchType: 'prototype-catalogue', variantConfirmed: false },
          match: 'prototype-catalogue',
        });
      }

      try {
        const upstream = await fetch(
          `https://world.openfoodfacts.org/api/v2/product/${barcode}.json?fields=code,product_name,brands,categories,quantity,ingredients_text,nutriments,allergens,image_front_url`,
          {
            headers: {
              'user-agent': 'SwadwisePrototype/0.1 (food-label-learning-demo)',
            },
          }
        );

        if (upstream.ok) {
          const body = (await upstream.json()) as { status?: number; product?: Record<string, any> };
          if (body.status === 1 && body.product) {
            const p = body.product;
            const n = p.nutriments || {};
            const sugar = numOrNull(n.sugars_100g);
            const satFat = numOrNull(n['saturated-fat_100g']);
            const sodiumRaw = numOrNull(n.sodium_100g);
            const saltRaw = numOrNull(n.salt_100g);
            const sodium =
              sodiumRaw !== null
                ? Math.round(sodiumRaw * 1000)
                : saltRaw !== null
                  ? Math.round(saltRaw * 400)
                  : null;
            const fibre = numOrNull(n.fiber_100g);
            const protein = numOrNull(n.proteins_100g);
            const energy = numOrNull(n['energy-kcal_100g']);

            return json({
              product: {
                id: `off-${barcode}`,
                barcode,
                name: p.product_name || 'Unnamed product',
                brand: p.brands || 'Brand unavailable',
                category: (p.categories || 'Packaged food').split(',')[0].trim() || 'Packaged food',
                size: p.quantity || 'Pack size unavailable',
                score: null,
                scoreLabel: 'Nutrition data found',
                ingredients: (p.ingredients_text || '')
                  .split(/[,;]/)
                  .map((s: string) => s.trim())
                  .filter(Boolean),
                nutrition: { energy, sugar, satFat, sodium, fibre, protein },
                allergens: (p.allergens || '')
                  .split(',')
                  .map((s: string) => s.replace(/^en:/, '').trim())
                  .filter(Boolean),
                flags: [],
                source: 'Open Food Facts (community contributed)',
                confidence: 'partial',
                updated: 'Live lookup',
                image: p.image_front_url || undefined,
                matchType: 'open-food-facts',
                variantConfirmed: false,
              },
              match: 'open-food-facts',
            });
          }
        }
      } catch {
        return json({
          product: null,
          notice: 'External catalogue lookup failed. Try again or enter the product manually.',
        });
      }

      return json({
        product: null,
        notice: 'No matching product found. This prototype will not guess product or nutrition details.',
      });
    }

    return env.ASSETS.fetch(request);
  },
};
