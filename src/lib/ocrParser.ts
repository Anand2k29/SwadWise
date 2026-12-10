import type { NutritionFacts } from '../types';

export type ParsedLabelDraft = {
  ingredients: string[];
  nutrition: NutritionFacts;
  detectedAllergens: string[];
  extractedFieldsCount: number;
  notes: string[];
};

/**
 * Upscales, converts to grayscale, and stretches contrast on a label photo
 * before Tesseract.js runs so small or low-contrast packaging text reads cleaner.
 */
export async function preprocessLabelImage(file: File): Promise<Blob | File> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    const minTargetWidth = 1400;
    const maxTargetWidth = 2000;
    const scale =
      bitmap.width < minTargetWidth
        ? Math.min(2.5, minTargetWidth / Math.max(1, bitmap.width))
        : bitmap.width > maxTargetWidth
          ? maxTargetWidth / bitmap.width
          : 1;

    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }

    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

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
      // Stretch contrast linearly so faint grey nutrition tables become crisp.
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

/**
 * Parses raw OCR label text into candidate ingredients and nutrition fields.
 * Missing or ambiguous fields strictly stay null so nothing is fabricated.
 */
export function parseNutritionLabelText(rawText: string): ParsedLabelDraft {
  const cleaned = rawText.replace(/\r/g, '\n');
  const notes: string[] = [];

  // Extract ingredients block if a standard label heading exists.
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
