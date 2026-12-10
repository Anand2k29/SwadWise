import catalogData from '../data/indianCatalog.json';
import trainedModelData from '../data/trainedModel.json';
import type { NutritionFacts, Product } from '../types';

type TfidfLogregModel = {
  classes: string[];
  vocabulary: Record<string, number>;
  idf: number[];
  coef: number[][];
  intercept: number[];
  ngramRange: [number, number];
  sublinearTf: boolean;
};

export type CategoryBenchmark = {
  count: number;
  energy?: { p25: number; median: number; p75: number };
  sugar?: { p25: number; median: number; p75: number };
  satFat?: { p25: number; median: number; p75: number };
  sodium?: { p25: number; median: number; p75: number };
  fibre?: { p25: number; median: number; p75: number };
  protein?: { p25: number; median: number; p75: number };
};

export type TrainedPrediction = {
  predictedCategory: string;
  categoryConfidence: number;
  hfssSignals: {
    highSugarProb: number;
    highSatFatProb: number;
    highSodiumProb: number;
  };
};

type CatalogRecord = {
  id: string;
  name: string;
  brand: string;
  category: string;
  subCategory: string;
  size: string;
  ingredients: string[];
  nutrition: NutritionFacts;
  source: string;
  updated: string;
};

const modelBundle = trainedModelData as unknown as {
  version: string;
  metrics: {
    categoryClassifier: { holdoutAccuracy: number; cv5MeanAccuracy: number };
  };
  categoryModel: TfidfLogregModel;
  riskModels: {
    highSugar: TfidfLogregModel;
    highSatFat: TfidfLogregModel;
    highSodium: TfidfLogregModel;
  };
};

const catalogBundle = catalogData as unknown as {
  totalItems: number;
  benchmarks: Record<string, CategoryBenchmark>;
  items: CatalogRecord[];
};

function tokenizeText(text: string): string[] {
  return text.toLowerCase().match(/[a-z0-9]{2,}/g) || [];
}

function buildTfidfVector(text: string, model: TfidfLogregModel): Map<number, number> {
  const unigrams = tokenizeText(text);
  const terms: string[] = [...unigrams];
  if (model.ngramRange[1] >= 2) {
    for (let i = 0; i < unigrams.length - 1; i += 1) {
      terms.push(`${unigrams[i]} ${unigrams[i + 1]}`);
    }
  }

  const tfCounts = new Map<number, number>();
  for (const term of terms) {
    const idx = model.vocabulary[term];
    if (idx !== undefined) {
      tfCounts.set(idx, (tfCounts.get(idx) || 0) + 1);
    }
  }

  const weighted = new Map<number, number>();
  let normSq = 0;
  for (const [idx, count] of tfCounts.entries()) {
    const tf = model.sublinearTf ? 1 + Math.log(count) : count;
    const val = tf * (model.idf[idx] ?? 1);
    weighted.set(idx, val);
    normSq += val * val;
  }

  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (const [idx, val] of weighted.entries()) {
      weighted.set(idx, val / norm);
    }
  }
  return weighted;
}

function predictProbabilities(text: string, model: TfidfLogregModel): number[] {
  const vec = buildTfidfVector(text, model);
  if (model.coef.length === 1 && model.classes.length === 2) {
    // Binary LogisticRegression in scikit-learn stores 1 row for positive class.
    let logit = model.intercept[0] ?? 0;
    const weights = model.coef[0];
    for (const [idx, val] of vec.entries()) {
      logit += (weights[idx] ?? 0) * val;
    }
    const p1 = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, logit))));
    return [1 - p1, p1];
  }

  const logits = model.classes.map((_, cIdx) => {
    let z = model.intercept[cIdx] ?? 0;
    const weights = model.coef[cIdx] || [];
    for (const [idx, val] of vec.entries()) {
      z += (weights[idx] ?? 0) * val;
    }
    return z;
  });

  const maxLogit = Math.max(...logits);
  const exps = logits.map((z) => Math.exp(Math.max(-30, Math.min(30, z - maxLogit))));
  const sumExps = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sumExps);
}

/**
 * Runs exact inference from the scikit-learn TF-IDF + LogisticRegression models
 * trained on 852 Indian packaged-food SKUs.
 */
export function predictProductInsights(
  name: string,
  brand: string,
  ingredientsText: string
): TrainedPrediction {
  const catInput = `${name} ${brand} ${ingredientsText}`.trim();
  const catProbs = predictProbabilities(catInput, modelBundle.categoryModel);
  let bestIdx = 0;
  for (let i = 1; i < catProbs.length; i += 1) {
    if (catProbs[i] > catProbs[bestIdx]) bestIdx = i;
  }

  const ingInput = ingredientsText.trim() || catInput;
  const sugarProbs = predictProbabilities(ingInput, modelBundle.riskModels.highSugar);
  const satFatProbs = predictProbabilities(ingInput, modelBundle.riskModels.highSatFat);
  const sodiumProbs = predictProbabilities(ingInput, modelBundle.riskModels.highSodium);

  return {
    predictedCategory: modelBundle.categoryModel.classes[bestIdx] || 'Packaged food',
    categoryConfidence: Math.round((catProbs[bestIdx] ?? 0) * 100),
    hfssSignals: {
      highSugarProb: Math.round((sugarProbs[1] ?? 0) * 100),
      highSatFatProb: Math.round((satFatProbs[1] ?? 0) * 100),
      highSodiumProb: Math.round((sodiumProbs[1] ?? 0) * 100),
    },
  };
}

export function getCategoryBenchmark(category: string): CategoryBenchmark | null {
  return catalogBundle.benchmarks[category] ?? null;
}

export function getCatalogSummary() {
  return {
    totalItems: catalogBundle.totalItems,
    modelAccuracyPct: Math.round(
      modelBundle.metrics.categoryClassifier.holdoutAccuracy * 100
    ),
  };
}

/**
 * Searches the normalized 852-SKU Indian packaged food dataset by name, brand, or category.
 */
export function searchIndianCatalog(query: string, limit = 12): Product[] {
  const tokens = query
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  if (!tokens.length) return [];

  const scored: Array<{ score: number; item: CatalogRecord }> = [];
  for (const item of catalogBundle.items) {
    const haystack = `${item.name} ${item.brand} ${item.category} ${item.subCategory}`.toLowerCase();
    let hits = 0;
    let bonus = 0;
    for (const tok of tokens) {
      if (haystack.includes(tok)) {
        hits += 1;
        if (item.name.toLowerCase().includes(tok)) bonus += 2;
        if (item.brand.toLowerCase().includes(tok)) bonus += 1;
      }
    }
    if (hits === tokens.length) {
      scored.push({ score: hits * 10 + bonus, item });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(({ item }) => ({
    id: item.id,
    barcode: 'Dataset lookup (no GTIN)',
    name: item.name,
    brand: item.brand,
    category: item.category,
    size: `${item.size} (normalized /100g)`,
    score: null,
    scoreLabel: 'Dataset nutrition found',
    ingredients: item.ingredients,
    nutrition: item.nutrition,
    allergens: [],
    flags: ['Indian dataset · verify pack'],
    source: item.source,
    confidence: 'partial',
    updated: item.updated,
    matchType: 'indian-dataset',
    variantConfirmed: false,
  }));
}

import { calculateScore } from './score';

/**
 * Finds up to 3 lower-sugar / lower-sodium / higher-scoring alternatives
 * in the same Indian food category from the 852-SKU dataset.
 */
export function findHealthierSwaps(current: Product, limit = 3): Product[] {
  const currentScore =
    typeof current.score === 'number' ? current.score : calculateScore(current.nutrition);
  const candidates: Array<{ score: number; product: Product }> = [];

  for (const item of catalogBundle.items) {
    if (item.category !== current.category) continue;
    if (item.id === current.id || item.name.toLowerCase() === current.name.toLowerCase()) continue;
    const s = calculateScore(item.nutrition);
    if (s === null) continue;
    if (currentScore !== null && s <= currentScore + 5) continue;

    candidates.push({
      score: s,
      product: {
        id: item.id,
        barcode: 'Dataset swap (no GTIN)',
        name: item.name,
        brand: item.brand,
        category: item.category,
        size: `${item.size} (normalized /100g)`,
        score: null,
        scoreLabel: 'Dataset nutrition found',
        ingredients: item.ingredients,
        nutrition: item.nutrition,
        allergens: [],
        flags: ['Category alternative · verify pack'],
        source: item.source,
        confidence: 'partial',
        updated: item.updated,
        matchType: 'indian-dataset',
        variantConfirmed: false,
      },
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, limit).map((c) => c.product);
}
