import assert from 'node:assert/strict';
import test from 'node:test';
import { explainIngredients } from '../src/data/indianAdditives.ts';
import { calculateScore, scoreLabel } from '../src/lib/score.ts';
import {
  buildPlainEnglishTakeaways,
  parseNutritionLabelText,
  reconstructOcrRows,
} from '../src/lib/ocrParser.ts';
import {
  findHealthierSwaps,
  getCategoryBenchmark,
  predictProductInsights,
  searchIndianCatalog,
} from '../src/lib/trainedModels.ts';
import fs from 'node:fs';
import path from 'node:path';
import worker from '../worker/index.ts';
import { extractLabelWithProviders } from '../worker/ocrVision.ts';
import { onRequestGet as pagesHealthGet } from '../functions/api/health.ts';
import { decodeBarcodeFromLuminance } from '../src/lib/barcodeScanner.ts';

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

test('reconstructOcrRows preserves horizontal nutrition table rows', () => {
  const text = reconstructOcrRows([
    { poly: [[10, 50], [90, 50], [90, 70], [10, 70]], text: 'Total Sugars' },
    { poly: [[10, 10], [80, 10], [80, 30], [10, 30]], text: 'Energy' },
    { poly: [[200, 12], [270, 12], [270, 32], [200, 32]], text: '468 kcal' },
    { poly: [[200, 52], [260, 52], [260, 72], [200, 72]], text: '15.2 g' },
  ]);
  assert.equal(text, 'Energy 468 kcal\nTotal Sugars 15.2 g');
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

  const takeaways = buildPlainEnglishTakeaways(
    { energy: 480, sugar: 10, satFat: 10, sodium: 1200, fibre: 3, protein: 7 },
    ['Corn', 'Rice', 'Wheat Flour', 'Palm Oil'],
    ['Milk']
  );
  assert.ok(takeaways.some((t) => t.tone === 'high' && /1200 mg sodium/i.test(t.headline)));
  assert.ok(takeaways.some((t) => t.tone === 'med' && /2\.5 tsp/i.test(t.headline)));
  assert.ok(takeaways.some((t) => /Corn, Rice, Wheat Flour/.test(t.headline)));
});

test('trained Indian ML models classify category, flag sugar/satFat patterns, and search 852 SKUs', () => {
  const prediction = predictProductInsights(
    'Parle Hide & Seek Chocolate Chip Cookies',
    'PARLE',
    'Refined wheat flour (maida), sugar, refined palm oil, invert sugar syrup, raising agents 500(ii), soy lecithin 322'
  );
  assert.equal(prediction.predictedCategory, 'Biscuits');
  assert.ok(prediction.categoryConfidence >= 60);
  assert.ok(prediction.hfssSignals.highSugarProb >= 60);

  const hits = searchIndianCatalog('Hide & Seek', 5);
  assert.ok(hits.length > 0);
  assert.equal(hits[0].matchType, 'indian-dataset');

  const bench = getCategoryBenchmark('Biscuits');
  assert.ok(bench !== null && bench.count > 50);

  const swaps = findHealthierSwaps(hits[0], 3);
  assert.ok(swaps.length > 0);
  assert.equal(swaps[0].category, 'Biscuits');

  const additives = explainIngredients(['Maida', 'INS 500(ii)', 'Soy lecithin 322', 'Invert sugar syrup']);
  assert.ok(additives.some((a) => a.id === 'ins-500-503'));
  assert.ok(additives.some((a) => a.id === 'ins-322'));
  assert.ok(additives.some((a) => a.id === 'hidden-sugars'));
});

test('worker /api/health, /api/ocr/extract fallback, and /api/product/:barcode respond cleanly', async () => {
  const mockEnv = {
    ASSETS: {
      fetch: async () => new Response('Not found', { status: 404 }),
    },
  };

  const healthRes = await worker.fetch(new Request('https://example.com/api/health'), mockEnv);
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as { ok: boolean; workersAiBound: boolean };
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.workersAiBound, false);

  const ocrRes = await worker.fetch(
    new Request('https://example.com/api/ocr/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ imageBase64: 'ZmFrZQ==' }),
    }),
    mockEnv
  );
  assert.equal(ocrRes.status, 200);
  const ocrJson = (await ocrRes.json()) as { available: boolean };
  assert.equal(ocrJson.available, false);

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

  const pagesHealth = await pagesHealthGet({ env: {} });
  assert.equal(pagesHealth.status, 200);
  const pagesHealthJson = (await pagesHealth.json()) as {
    ok: boolean;
    workersAiBound: boolean;
    visionProviders: string[];
  };
  assert.equal(pagesHealthJson.ok, true);
  assert.equal(pagesHealthJson.workersAiBound, false);
  assert.deepEqual(pagesHealthJson.visionProviders, []);
});

test('worker /api/ocr/extract handles malformed JSON, oversized payloads, and AI response shapes', async () => {
  const mockEnv = {
    ASSETS: { fetch: async () => new Response('Not found', { status: 404 }) },
  };

  const oversizedRes = await worker.fetch(
    new Request('https://example.com/api/ocr/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ imageBase64: 'A'.repeat(3_200_005) }),
    }),
    mockEnv
  );
  assert.equal(oversizedRes.status, 400);
  const oversizedJson = (await oversizedRes.json()) as { available: boolean; notice: string };
  assert.equal(oversizedJson.available, false);
  assert.match(oversizedJson.notice, /too large/i);

  const malformedBodyRes = await worker.fetch(
    new Request('https://example.com/api/ocr/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{invalid-json',
    }),
    mockEnv
  );
  assert.equal(malformedBodyRes.status, 200);
  const malformedJson = (await malformedBodyRes.json()) as { available: boolean; notice: string };
  assert.equal(malformedJson.available, false);

  const fencedDraftRes = await extractLabelWithProviders('ZmFrZQ==', {
    AI: {
      run: async () => ({
        response:
          '```json\n{"productName":"Masala Oats","brand":"Saffola","ingredients":["Oats","Spices"],"allergens":[],"energyKcalPer100g":390,"sugarGPer100g":2.1,"satFatGPer100g":1.5,"sodiumMgPer100g":520,"fibreGPer100g":9.2,"proteinGPer100g":11.4,"rawText":"Oats"}\n```',
      }),
    },
  });
  assert.equal(fencedDraftRes.available, true);
  assert.equal(fencedDraftRes.provider, 'Cloudflare Workers AI');
  assert.equal(fencedDraftRes.draft?.productName, 'Masala Oats');
  assert.equal(fencedDraftRes.draft?.nutrition.sodium, 520);

  const proseAiRes = await extractLabelWithProviders('ZmFrZQ==', {
    AI: {
      run: async () => ({ response: 'Sorry, I cannot read this label clearly.' }),
    },
  });
  assert.equal(proseAiRes.available, false);
  assert.match(proseAiRes.notice || '', /non-JSON/i);
});

function renderSvgBarcodeToGrayscale(svgText: string): {
  gray: Uint8ClampedArray;
  width: number;
  height: number;
} {
  const vbMatch = svgText.match(/width="(\d+)" height="(\d+)"/);
  const width = vbMatch ? Number(vbMatch[1]) : 357;
  const height = vbMatch ? Number(vbMatch[2]) : 170;
  const gray = new Uint8ClampedArray(width * height).fill(255);
  const barRegex = /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"\/>/g;
  let m: RegExpExecArray | null;
  while ((m = barRegex.exec(svgText)) !== null) {
    const x0 = Number(m[1]);
    const y0 = Number(m[2]);
    const bw = Number(m[3]);
    const bh = Number(m[4]);
    for (let y = y0; y < Math.min(height, y0 + bh); y += 1) {
      for (let x = x0; x < Math.min(width, x0 + bw); x += 1) {
        gray[y * width + x] = 17;
      }
    }
  }
  return { gray, width, height };
}

test('barcodeScanner decodes real EAN-13 barcode pixels and matches the expected catalogue product', async () => {
  const mockEnv = {
    ASSETS: { fetch: async () => new Response('Not found', { status: 404 }) },
  };

  for (const [code, expectedName] of [
    ['8901058001235', 'Classic Oats'],
    ['8901491101011', 'Roasted Chana'],
  ]) {
    const svgPath = path.resolve(process.cwd(), 'public', 'test-barcodes', `${code}.svg`);
    const svg = fs.readFileSync(svgPath, 'utf-8');
    const { gray, width, height } = renderSvgBarcodeToGrayscale(svg);
    const decoded = decodeBarcodeFromLuminance(gray, width, height, { thorough: true });
    assert.equal(decoded, code);

    const apiRes = await worker.fetch(new Request(`https://example.com/api/product/${decoded}`), mockEnv);
    assert.equal(apiRes.status, 200);
    const json = (await apiRes.json()) as {
      match: string;
      product: { barcode: string; name: string; variantConfirmed: boolean };
    };
    assert.equal(json.match, 'prototype-catalogue');
    assert.equal(json.product.barcode, code);
    assert.equal(json.product.name, expectedName);
    assert.equal(json.product.variantConfirmed, false);
  }
});
