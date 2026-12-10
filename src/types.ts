export type MatchSource =
  | 'prototype-catalogue'
  | 'open-food-facts'
  | 'indian-dataset'
  | 'user-entered';

export type NutritionFacts = {
  energy: number | null;
  sugar: number | null;
  satFat: number | null;
  sodium: number | null;
  fibre: number | null;
  protein: number | null;
};

export type Product = {
  id: string;
  barcode: string;
  name: string;
  brand: string;
  category: string;
  size: string;
  score: number | null;
  scoreLabel: string;
  ingredients: string[];
  nutrition: NutritionFacts;
  allergens: string[];
  flags: string[];
  source: string;
  confidence: 'verified' | 'partial' | 'demo';
  updated: string;
  image?: string;
  matchType?: MatchSource;
  variantConfirmed?: boolean;
};

export type LookupResult = {
  product: Product | null;
  match?: MatchSource;
  notice?: string;
};

export type Screen = 'home' | 'scan' | 'basket' | 'insights' | 'alerts' | 'profile';
