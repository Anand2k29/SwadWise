import { demoProducts } from '../../../src/data/products';

const numOrNull = (x: unknown): number | null => {
  if (x === undefined || x === null || x === '') return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};

export async function onRequestGet(context: { params: Record<string, string> }): Promise<Response> {
  const barcode = String(context.params.barcode || '').replace(/\s/g, '');
  const json = (data: unknown, status = 200) =>
    Response.json(data, { status, headers: { 'cache-control': 'no-store' } });

  if (!/^\d{8,14}$/.test(barcode)) {
    return json({ error: 'Enter a valid 8–14 digit barcode.' }, 400);
  }

  const local = demoProducts.find((product) => product.barcode === barcode);
  if (local) {
    return json({
      product: { ...local, matchType: 'prototype-catalogue', variantConfirmed: false },
      match: 'prototype-catalogue',
    });
  }

  try {
    const response = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${barcode}.json?fields=code,product_name,brands,categories,quantity,ingredients_text,nutriments,allergens,image_front_url`,
      { headers: { 'user-agent': 'SwadwisePrototype/0.1' } }
    );
    const body = (await response.json()) as { status?: number; product?: Record<string, any> };
    const p = body?.product;

    if (response.ok && body.status === 1 && p) {
      const n = p.nutriments || {};
      const sodiumRaw = numOrNull(n.sodium_100g);
      const saltRaw = numOrNull(n.salt_100g);
      const nutrition = {
        energy: numOrNull(n['energy-kcal_100g']),
        sugar: numOrNull(n.sugars_100g),
        satFat: numOrNull(n['saturated-fat_100g']),
        sodium:
          sodiumRaw !== null
            ? Math.round(sodiumRaw * 1000)
            : saltRaw !== null
              ? Math.round(saltRaw * 400)
              : null,
        fibre: numOrNull(n.fiber_100g),
        protein: numOrNull(n.proteins_100g),
      };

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
            .map((x: string) => x.trim())
            .filter(Boolean),
          nutrition,
          allergens: (p.allergens || '')
            .split(',')
            .map((x: string) => x.replace(/^en:/, '').trim())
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
  } catch {
    return json({
      product: null,
      notice: 'External catalogue lookup failed. Try again or enter the product manually.',
    });
  }

  return json({
    product: null,
    notice: 'No matching product found. Swadwise will not guess product or nutrition details.',
  });
}
