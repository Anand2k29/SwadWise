import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateScore, scoreLabel } from '../src/lib/score.ts';
import { parseNutritionLabelText } from '../src/lib/ocrParser.ts';
import worker from '../worker/index.ts';

test('calculateScore returns null when any nutrition field is missing', () => {
  const result = calculateScore({
    energy: 350,
    sugar: 5,
    satFat: 1.5,
    sodium: null,
    fibre: 4,
    protein: 8,
  });
  assert.equal(result, null);
  assert.equal(scoreLabel(result), 'Not enough nutrition data');
});

test('calculateScore computes bounded score for complete nutrition', () => {
  const result = calculateScore({
    energy: 389,
    sugar: 1.0,
    satFat: 1.2,
    sodium: 6,
    fibre: 10.6,
    protein: 16.9,
  });
  assert.equal(typeof result, 'number');
  assert.ok(result !== null && result >= 75 && result <= 100);
});

test('parseNutritionLabelText extracts ingredients, nutrition, salt-to-sodium, and keeps missing null', () => {
  const sample = `
    Ingredients: Whole wheat flour, Sugar, Edible vegetable oil (palm), Milk solids, Iodised salt.
    Nutrition Information (per 100 g)
    Energy: 468 kcal
    Protein: 7.2 g
    Total Sugars: 15.2 g
    Saturated Fat: 5.1 g
    Salt: 1.0 g
  `;
  const parsed = parseNutritionLabelText(sample);
  assert.equal(parsed.nutrition.energy, 468);
  assert.equal(parsed.nutrition.protein, 7.2);
  assert.equal(parsed.nutrition.sugar, 15.2);
  assert.equal(parsed.nutrition.satFat, 5.1);
  assert.equal(parsed.nutrition.sodium, 400);
  assert.equal(parsed.nutrition.fibre, null);
  assert.ok(parsed.ingredients.some((i) => /whole wheat flour/i.test(i)));
  assert.ok(parsed.detectedAllergens.some((a) => /milk/i.test(a)));
  assert.ok(parsed.detectedAllergens.some((a) => /wheat/i.test(a)));
});

test('worker /api/health and /api/product/:barcode respond cleanly', async () => {
  const mockEnv = {
    ASSETS: {
      fetch: async () => new Response('Not found', { status: 404 }),
    },
  };

  const healthRes = await worker.fetch(new Request('https://example.com/api/health'), mockEnv);
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as { ok: boolean; app: string };
  assert.equal(healthJson.ok, true);

  const invalidRes = await worker.fetch(new Request('https://example.com/api/product/abc'), mockEnv);
  assert.equal(invalidRes.status, 400);

  const demoRes = await worker.fetch(
    new Request('https://example.com/api/product/8901058001235'),
    mockEnv
  );
  assert.equal(demoRes.status, 200);
  const demoJson = (await demoRes.json()) as {
    match: string;
    product: { name: string; variantConfirmed: boolean };
  };
  assert.equal(demoJson.match, 'prototype-catalogue');
  assert.equal(demoJson.product.name, 'Classic Oats');
  assert.equal(demoJson.product.variantConfirmed, false);
});
