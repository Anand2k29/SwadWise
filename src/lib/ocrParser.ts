import type { NutritionFacts } from '../types';
import { drawFileToWhiteCanvas } from './imageUtils';

export type OcrBoxItem = {
  poly: Array<[number, number]>;
  text: string;
  score?: number;
};

export type ParsedLabelDraft = {
  ingredients: string[];
  nutrition: NutritionFacts;
  detectedAllergens: string[];
  extractedFieldsCount: number;
  notes: string[];
};

/**
 * Reconstructs reading order from PaddleOCR detection boxes by grouping
 * items on similar vertical baselines and sorting each row left-to-right.
 */
export function reconstructOcrRows(items: OcrBoxItem[]): string {
  const positioned = items
    .map((item) => {
      const text = item.text.trim();
      if (!text || !item.poly.length) return null;
      const ys = item.poly.map((p) => p[1]);
      const xs = item.poly.map((p) => p[0]);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const minX = Math.min(...xs);
      return {
        text,
        minX,
        centerY: (minY + maxY) / 2,
        height: Math.max(8, maxY - minY),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (!positioned.length) return '';

  positioned.sort((a, b) => a.centerY - b.centerY || a.minX - b.minX);

  const avgHeight =
    positioned.reduce((sum, item) => sum + item.height, 0) / positioned.length;
  const rowTolerance = Math.max(10, avgHeight * 0.55);

  const rows: Array<{ anchorY: number; cells: typeof positioned }> = [];
  for (const item of positioned) {
    const lastRow = rows[rows.length - 1];
    if (lastRow && Math.abs(item.centerY - lastRow.anchorY) <= rowTolerance) {
      lastRow.cells.push(item);
      lastRow.anchorY =
        lastRow.cells.reduce((sum, c) => sum + c.centerY, 0) / lastRow.cells.length;
    } else {
      rows.push({ anchorY: item.centerY, cells: [item] });
    }
  }

  return rows
    .map((row) =>
      row.cells
        .sort((a, b) => a.minX - b.minX)
        .map((c) => c.text)
        .join(' ')
    )
    .join('\n');
}

/**
 * Upscales, converts to grayscale, and stretches contrast on a label photo
 * before Tesseract.js runs using HTMLImageElement (compatible with all formats).
 */
export async function preprocessLabelImage(file: File | Blob): Promise<Blob> {
  if (typeof document === 'undefined') {
    return file;
  }

  try {
    const canvas = await drawFileToWhiteCanvas(file, {
      minWidth: 1400,
      maxWidth: 2000,
      padding: 12,
    });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return file;

    const { width, height } = canvas;
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;

    let minLum = 255;
    let maxLum = 0;
    const lum = new Uint8ClampedArray(width * height);

    for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
      const y = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      lum[p] = y;
      if (y < minLum) minLum = y;
      if (y > maxLum) maxLum = y;
    }

    const range = Math.max(1, maxLum - minLum);
    for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
      const stretched = Math.min(255, Math.max(0, Math.round(((lum[p] - minLum) / range) * 255)));
      data[i] = stretched;
      data[i + 1] = stretched;
      data[i + 2] = stretched;
    }

    ctx.putImageData(imageData, 0, 0);

    const processedBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/png')
    );

    return processedBlob ?? file;
  } catch {
    return file;
  }
}

/**
 * Resizes and compresses a label photo to JPEG base64 for Cloudflare Workers AI extraction.
 */
export async function compressImageToBase64(file: File | Blob, maxDimension = 1280): Promise<string> {
  const canvas = await drawFileToWhiteCanvas(file, {
    minWidth: 400,
    maxWidth: maxDimension,
    padding: 0,
  });
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return dataUrl.split(',')[1] || '';
}

function matchNumericValue(text: string, patterns: RegExp[]): number | null {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) {
      const normalized = match[1].replace(',', '.');
      const parsed = Number(normalized);
      if (Number.isFinite(parsed) && parsed >= 0) {
        return Math.round(parsed * 100) / 100;
      }
    }
  }
  return null;
}

const ALLERGEN_KEYWORDS: { pattern: RegExp; label: string }[] = [
  { pattern: /\b(milk|milk solids|whey|casein|butter|ghee|lactose)\b/i, label: 'Milk (keyword match)' },
  { pattern: /\b(wheat|maida|gluten|barley|rye|atta)\b/i, label: 'Wheat / gluten (keyword match)' },
  { pattern: /\b(soy|soya|soybean|lecithin)\b/i, label: 'Soy (keyword match)' },
  { pattern: /\b(peanut|groundnut)\b/i, label: 'Peanuts (keyword match)' },
  { pattern: /\b(almond|cashew|walnut|pistachio|hazelnut|tree nut)\b/i, label: 'Tree nuts (keyword match)' },
  { pattern: /\b(sesame|til)\b/i, label: 'Sesame (keyword match)' },
  { pattern: /\b(mustard)\b/i, label: 'Mustard (keyword match)' },
  { pattern: /\b(sulphite|sulfite|ins\s*22[0-8])\b/i, label: 'Sulphites (keyword match)' },
  { pattern: /\b(egg|albumen)\b/i, label: 'Egg (keyword match)' },
];

export function parseNutritionLabelText(rawText: string): ParsedLabelDraft {
  const cleaned = rawText.replace(/\r/g, '\n');
  const notes: string[] = [];

  let ingredients: string[] = [];
  const ingredientsMatch = cleaned.match(
    /(?:ingredients|सामग्री)\s*[:\-]?\s*([\s\S]+?)(?=\n\s*(?:nutrition|nutritional|allergen|contains|storage|best before|net weight|mrp|fssai|$))/i
  );
  if (ingredientsMatch?.[1]) {
    ingredients = ingredientsMatch[1]
      .replace(/\n+/g, ' ')
      .split(/[,;]/)
      .map((item) => item.trim())
      .filter((item) => item.length > 1 && item.length < 120);
  }

  const energy = matchNumericValue(cleaned, [
    /energy\s*(?:\(kcal\))?\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*(?:kcal|cal)/i,
    /calories\s*[:\-]?\s*(\d+(?:[.,]\d+)?)/i,
  ]);

  const sugar = matchNumericValue(cleaned, [
    /(?:total\s*sugars?|of\s*which\s*sugars?|added\s*sugars?|sugars?)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*g\b/i,
  ]);

  const satFat = matchNumericValue(cleaned, [
    /saturated\s*(?:fat|fatty\s*acids?)\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*g\b/i,
  ]);

  let sodium = matchNumericValue(cleaned, [
    /sodium\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*mg\b/i,
  ]);

  if (sodium === null) {
    const sodiumInGrams = matchNumericValue(cleaned, [
      /sodium\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*g\b/i,
    ]);
    if (sodiumInGrams !== null) {
      sodium = Math.round(sodiumInGrams * 1000);
      notes.push('Converted sodium from g to mg.');
    } else {
      const saltInGrams = matchNumericValue(cleaned, [
        /salt\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*g\b/i,
      ]);
      if (saltInGrams !== null) {
        sodium = Math.round(saltInGrams * 400);
        notes.push('Estimated sodium (mg) from salt (g × 400). Verify on pack.');
      }
    }
  }

  const fibre = matchNumericValue(cleaned, [
    /(?:dietary\s*fib(?:re|er)|fib(?:re|er))\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*g\b/i,
  ]);

  const protein = matchNumericValue(cleaned, [
    /protein\s*[:\-]?\s*(\d+(?:[.,]\d+)?)\s*g\b/i,
  ]);

  const nutrition: NutritionFacts = { energy, sugar, satFat, sodium, fibre, protein };
  const extractedFieldsCount = Object.values(nutrition).filter((v) => v !== null).length;

  const detectedAllergens = ALLERGEN_KEYWORDS.filter(({ pattern }) => pattern.test(cleaned)).map(
    ({ label }) => label
  );

  if (extractedFieldsCount > 0) {
    notes.push('Check whether extracted values are per 100 g/ml or per serving before saving.');
  } else if (cleaned.trim()) {
    notes.push('No standard nutrition numbers matched automatically; enter values manually if needed.');
  }

  return {
    ingredients,
    nutrition,
    detectedAllergens,
    extractedFieldsCount,
    notes,
  };
}

export type SimpleTakeaway = {
  tone: 'high' | 'med' | 'good' | 'info';
  headline: string;
  detail: string;
};

/**
 * Translates per-100g nutrition and ingredients into plain-language takeaways
 * designed for both teenagers and older adults. Strictly observational, not medical advice.
 */
export function buildPlainEnglishTakeaways(
  nutrition: NutritionFacts,
  ingredients: string[],
  allergens: string[]
): SimpleTakeaway[] {
  const items: SimpleTakeaway[] = [];

  if (nutrition.sodium !== null) {
    if (nutrition.sodium >= 600) {
      items.push({
        tone: 'high',
        headline: `Very salty (${nutrition.sodium} mg sodium per 100 g)`,
        detail: 'More than half of a typical 2,000 mg daily adult guideline in 100 g. Eat a small portion.',
      });
    } else if (nutrition.sodium >= 300) {
      items.push({
        tone: 'med',
        headline: `Moderate salt (${nutrition.sodium} mg sodium per 100 g)`,
        detail: 'Worth checking if you are limiting salt.',
      });
    } else {
      items.push({
        tone: 'good',
        headline: `Lower salt (${nutrition.sodium} mg sodium per 100 g)`,
        detail: 'Relatively light on sodium per 100 g.',
      });
    }
  }

  if (nutrition.satFat !== null) {
    if (nutrition.satFat >= 5) {
      items.push({
        tone: 'high',
        headline: `High saturated fat (${nutrition.satFat} g per 100 g)`,
        detail: 'Often comes from fried oils, palm oil, or butter.',
      });
    } else if (nutrition.satFat > 2) {
      items.push({
        tone: 'med',
        headline: `Moderate saturated fat (${nutrition.satFat} g per 100 g)`,
        detail: 'Fine occasionally; compare packs if eaten daily.',
      });
    }
  }

  if (nutrition.sugar !== null) {
    const tsp = Math.round((nutrition.sugar / 4) * 10) / 10;
    if (nutrition.sugar >= 15) {
      items.push({
        tone: 'high',
        headline: `High sugar (${nutrition.sugar} g — about ${tsp} tsp per 100 g)`,
        detail: 'Better kept as an occasional treat rather than an everyday snack.',
      });
    } else if (nutrition.sugar > 5) {
      items.push({
        tone: 'med',
        headline: `Moderate sugar (${nutrition.sugar} g — about ${tsp} tsp per 100 g)`,
        detail: 'Check whether the ingredients list added sugar or syrup.',
      });
    } else {
      items.push({
        tone: 'good',
        headline: `Low sugar (${nutrition.sugar} g per 100 g)`,
        detail: 'Very little sugar per 100 g.',
      });
    }
  }

  if (
    (nutrition.fibre !== null && nutrition.fibre >= 6) ||
    (nutrition.protein !== null && nutrition.protein >= 10)
  ) {
    const parts: string[] = [];
    if (nutrition.fibre !== null && nutrition.fibre >= 6) parts.push(`${nutrition.fibre} g fibre`);
    if (nutrition.protein !== null && nutrition.protein >= 10) parts.push(`${nutrition.protein} g protein`);
    items.push({
      tone: 'good',
      headline: `Good ${parts.join(' & ')} per 100 g`,
      detail: 'Helps keep you fuller for longer.',
    });
  }

  if (ingredients.length > 0) {
    items.push({
      tone: 'info',
      headline: `Mainly made of: ${ingredients.slice(0, 3).join(', ')}`,
      detail: 'Food labels always list the heaviest ingredients first.',
    });
  }

  if (allergens.length > 0) {
    items.push({
      tone: 'high',
      headline: `Possible allergen alert: ${allergens.join(', ')}`,
      detail: 'Always double-check the printed warning on the packet.',
    });
  }

  return items;
}
