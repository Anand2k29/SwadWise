# ML Validation & Limitations Report

This document records the dataset provenance, class distribution, evaluation protocol, confusion matrices, duplicate/leakage audit, and safety boundaries for the lightweight TF-IDF + Logistic Regression models trained by [`scripts/train_swadwise_models.py`](../scripts/train_swadwise_models.py) and executed in the browser via [`src/lib/trainedModels.ts`](../src/lib/trainedModels.ts).

> [!IMPORTANT]
> **Critical Safety Boundary — Ingredient Predictions Are Not Nutrition Measurements**
> Swadwise’s ingredient-pattern models **must never** be interpreted or presented as verified sugar, saturated fat, or sodium values. Missing nutrition values remain `null`, score calculation withholds numeric scores when nutrients are absent ([`src/lib/score.ts`](../src/lib/score.ts)), and ingredient-based outputs are strictly labelled as **advisory patterns** requiring physical-pack verification.

---

## 1. Dataset Source and Licensing

### Primary Supervised Training Dataset
- **Dataset:** `jocelyndumlao/indian-packaged-foods-nutritional-composition` (Kaggle)
- **Local File:** `dataset/indian-packaged-foods-nutritional-composition/Indian Packaged Foods Nutritional Composition Data/packaged_foods_india.csv` (`852` records, `25` columns, UTF-8 CSV)
- **License (from included dataset `Readme.md`):** **CC BY 4.0** (attribution required for redistribution or derivative dataset releases)
- **Provenance Notes:** In the `Source_of_Data` column across all `852` rows, `850` entries are blank, `1` is `ZEPTO`, and `1` is `BLINKIT`. No independent laboratory verification or brand audit accompanies the CSV.

### Auxiliary Datasets (Non-Supervised / Offline Benchmarks Only)
- **Indian Food 101 (`nehaprabhavalkar/indian-food-101`, `indian_food.csv`, `255` dishes):** Used only to count top traditional culinary ingredient terms (`topDishIngredients` in `src/data/trainedModel.json`). Not used to train any category or HFSS classifier. Verify the upstream Kaggle license terms before redistributing derived tables.
- **OCR Barcodes Detection (`trainingdatapro/ocr-barcodes-detection`, `11` images + `annotations.xml`):** Used strictly as an offline decode benchmark for OpenCV `BarcodeDetector` (`9/11` full-frame decode). Not used in any ML classifier.

### Model Artifacts Exported to the App
- `src/data/trainedModel.json` (`228,794` bytes): Exported TF-IDF vocabularies, IDF arrays, Logistic Regression coefficients/intercepts, summary metrics, and top `INS`/culinary ingredient counts.
- `src/data/indianCatalog.json` (`521,402` bytes): Per-100 g normalized catalog search index and category quartile benchmarks (`p25`, `median`, `p75`).

---

## 2. Number of Samples in Each Category

`scripts/train_swadwise_models.py` maps `13` raw uppercase CSV `Category` labels (`N = 852`) into `9` consolidated grocery categories via `CATEGORY_MAP`:

| Consolidated Category | Raw CSV Labels Combined | Total Samples (`N = 852`) | Share | Train (`80%`) | Test (`20%`) |
|---|---|---:|---:|---:|---:|
| Chocolates & Sweets | `CHOCOLATE` (`193`), `SWEETS` (`33`) | **226** | 26.5% | 181 | 45 |
| Snacks | `SNACKS` (`138`) | **138** | 16.2% | 110 | 28 |
| Instant Food | `INSTANT FOOD` (`133`) | **133** | 15.6% | 106 | 27 |
| Beverages | `JUICE` (`118`) | **118** | 13.8% | 94 | 24 |
| Biscuits | `BISCUIT` (`114`) | **114** | 13.4% | 91 | 23 |
| Spreads & Sauces | `SPREAD` (`20`), `SAUCE` (`19`) | **39** | 4.6% | 31 | 8 |
| Ice Cream | `ICEREAMES` (`37`, raw CSV typo) | **37** | 4.3% | 30 | 7 |
| Bakery & Cakes | `CAKE` (`27`), `WAFFLE` (`6`), `WAFER` (`3`) | **36** | 4.2% | 29 | 7 |
| Dairy | `DAIRY` (`11`) | **11** | 1.3% | 9 | 2 |
| **Total** | **13 raw labels** | **852** | **100.0%** | **681** | **171** |

### Ingredient-Pattern HFSS Binary Datasets (`N = 836`)
Rows missing `Sugar_g` (`8` rows), `Saturated_Fat_g` (`10` rows), or `Sodium_mg` (`7` rows) are excluded (`16` rows dropped total; `836` complete rows remain). Per-serving nutrients are normalized per `100 g` (`val * 100 / Serving_Size_g`):

| Binary Advisory Target (per 100 g) | Total Samples | Positive (`1`) | Negative (`0`) | Positive Rate | Train (`80%`) | Test (`20%`) |
|---|---:|---:|---:|---:|---:|---:|
| `highSugar` (`sugar > 10 g`) | 836 | 510 | 326 | 61.0% | 668 | 168 |
| `highSatFat` (`satFat > 4 g`) | 836 | 452 | 384 | 54.1% | 668 | 168 |
| `highSodium` (`sodium > 400 mg`) | 836 | 209 | 627 | 25.0% | 668 | 168 |

---

## 3. Train/Test Split

- **Category Classifier (`N = 852`):**
  - Input document: `"{Item name} {Brand_Name} {Sub_Category} {Ingredients}"`
  - Vectorizer: `TfidfVectorizer(lowercase=True, ngram_range=(1, 2), min_df=2, max_features=1200, sublinear_tf=True, token_pattern=r"(?u)\b[a-zA-Z0-9]{2,}\b")`
  - Split: `train_test_split(..., test_size=0.2, random_state=42, stratify=category_labels)` → **681 train / 171 test**.
  - Classifier: `LogisticRegression(C=3.0, max_iter=1000, class_weight="balanced", random_state=42)`.
- **HFSS Ingredient Estimators (`N = 836` each):**
  - Input document: raw `Ingredients` string only.
  - Vectorizer: `TfidfVectorizer` with the same tokenizer/n-grams and `max_features=900`.
  - Split: `train_test_split(..., test_size=0.2, random_state=42, stratify=y_all)` → **668 train / 168 test**.
  - Classifier: `LogisticRegression(C=2.0, max_iter=1000, class_weight="balanced", random_state=42)`.
- **Final Export Behavior & Train/Serve Skew:**
  1. After measuring holdout metrics on the `20%` split, `scripts/train_swadwise_models.py` **refits both vectorizer and classifier on 100% of available rows** (`852` / `836`) before writing `src/data/trainedModel.json`.
  2. Training text includes `Sub_Category`, whereas live browser inference in `predictProductInsights()` (`src/lib/trainedModels.ts`) passes `"{name} {brand} {ingredientsText}"` without `Sub_Category`. Evaluating the frozen 171-row holdout model without `Sub_Category` reduces holdout accuracy slightly from **91.23%** to **90.06%**.

---

## 4. Cross-Validation Methodology

- **Training Script Protocol (`scripts/train_swadwise_models.py`):**
  - Uses `StratifiedKFold(n_splits=5, shuffle=True, random_state=42)` with `cross_val_score(..., scoring="accuracy")` on the category task (`n = 852`).
  - **Methodological flaw noted during validation:** `cat_vec.fit_transform(category_texts)` is called once on **all 852 rows** *before* `cross_val_score(...)`. That leaks document frequency (`idf_`) statistics and the `min_df=2` vocabulary selection across validation folds.
  - Additionally, the training script does **not** run cross-validation on the three HFSS binary models (`highSugar`, `highSatFat`, `highSodium`), reporting only single-split holdout numbers.
- **Re-Evaluated Leakage-Free 5-Fold Stratified CV (`sklearn.pipeline.make_pipeline`):**
  Fitting `TfidfVectorizer` strictly inside each training fold yields:

| Model & Evaluation Protocol | Accuracy Mean ± Std | Per-Fold Accuracy | Macro / Binary F1 Mean ± Std |
|---|---|---|---|
| Category (script pre-fit TF-IDF, includes `Sub_Category`) | **91.79% ± 0.97%** | `91.23%, 91.23%, 92.94%, 92.94%, 90.59%` | *(not computed in script)* |
| Category (**leakage-free Pipeline**, includes `Sub_Category`) | **91.31% ± 0.94%** | `91.23%, 91.23%, 92.94%, 90.00%, 91.18%` | Macro-F1: **0.888 ± 0.022** |
| Category (**leakage-free Pipeline**, excluding `Sub_Category` to match UI) | **88.15% ± 2.22%** | — | — |
| `highSugar` (**leakage-free Pipeline**, 5-fold CV) | **85.52% ± 2.73%** | — | Pos-F1: **0.882 ± 0.023** |
| `highSatFat` (**leakage-free Pipeline**, 5-fold CV) | **84.81% ± 3.18%** | — | Pos-F1: **0.860 ± 0.031** |
| `highSodium` (**leakage-free Pipeline**, 5-fold CV) | **85.64% ± 2.26%** | — | Pos-F1: **0.740 ± 0.031** |

---

## 5. Confusion Matrix and Precision / Recall / F1

### 5.1 Category Classifier Holdout (`n = 171`, `random_state = 42`)

Rows = **True Class**, Columns = **Predicted Class** (abbreviations: **Bk** Bakery & Cakes, **Bv** Beverages, **Bs** Biscuits, **Ch** Chocolates & Sweets, **Dy** Dairy, **IC** Ice Cream, **IF** Instant Food, **Sn** Snacks, **SS** Spreads & Sauces):

| True \ Pred | Bk | Bv | Bs | Ch | Dy | IC | IF | Sn | SS | Support |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Bakery & Cakes (Bk)** | **5** | 0 | 0 | 2 | 0 | 0 | 0 | 0 | 0 | 7 |
| **Beverages (Bv)** | 0 | **24** | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 24 |
| **Biscuits (Bs)** | 1 | 0 | **20** | 2 | 0 | 0 | 0 | 0 | 0 | 23 |
| **Chocolates & Sweets (Ch)** | 0 | 1 | 0 | **42** | 1 | 0 | 1 | 0 | 0 | 45 |
| **Dairy (Dy)** | 0 | 1 | 0 | 0 | **1** | 0 | 0 | 0 | 0 | 2 |
| **Ice Cream (IC)** | 0 | 0 | 0 | 1 | 0 | **6** | 0 | 0 | 0 | 7 |
| **Instant Food (IF)** | 1 | 0 | 1 | 0 | 0 | 0 | **24** | 1 | 0 | 27 |
| **Snacks (Sn)** | 0 | 0 | 0 | 0 | 0 | 0 | 1 | **27** | 0 | 28 |
| **Spreads & Sauces (SS)** | 0 | 0 | 0 | 1 | 0 | 0 | 0 | 0 | **7** | 8 |

**Per-Class Precision, Recall, and F1 (`n = 171`):**

| Category | Precision | Recall | F1-Score | Support |
|---|---:|---:|---:|---:|
| Bakery & Cakes | 0.714 | 0.714 | 0.714 | 7 |
| Beverages | 0.923 | 1.000 | 0.960 | 24 |
| Biscuits | 0.952 | 0.870 | 0.909 | 23 |
| Chocolates & Sweets | 0.875 | 0.933 | 0.903 | 45 |
| Dairy | 0.500 | 0.500 | 0.500 | 2 |
| Ice Cream | 1.000 | 0.857 | 0.923 | 7 |
| Instant Food | 0.923 | 0.889 | 0.906 | 27 |
| Snacks | 0.964 | 0.964 | 0.964 | 28 |
| Spreads & Sauces | 1.000 | 0.875 | 0.933 | 8 |
| **Overall Accuracy** | **0.912** | **0.912** | **0.912** | **171** |
| **Macro Average** | **0.872** | **0.845** | **0.857** | **171** |
| **Weighted Average** | **0.914** | **0.912** | **0.912** | **171** |

### 5.2 HFSS Ingredient-Pattern Binary Classifiers (`n = 168` Holdout Each)

| Model | Confusion Matrix `[[TN, FP], [FN, TP]]` | Class `0` (P / R / F1 / Supp) | Class `1` (P / R / F1 / Supp) | Accuracy | Macro F1 | Weighted F1 |
|---|---|---|---|---:|---:|---:|
| `highSugar` | `[[55, 11], [13, 89]]` | 0.809 / 0.833 / 0.821 (`66`) | 0.890 / 0.873 / 0.881 (`102`) | **85.71%** | 0.851 | 0.858 |
| `highSatFat` | `[[64, 13], [9, 82]]` | 0.877 / 0.831 / 0.853 (`77`) | 0.863 / 0.901 / 0.882 (`91`) | **86.90%** | 0.868 | 0.869 |
| `highSodium` | `[[110, 16], [9, 33]]` | 0.924 / 0.873 / 0.898 (`126`) | 0.673 / 0.786 / 0.725 (`42`) | **85.12%** | 0.812 | 0.855 |

---

## 6. Class Imbalance and Limitations

1. **Severe Long-Tail Category Imbalance (20.5:1 ratio):** `Chocolates & Sweets` (`226` rows) outnumbers `Dairy` (`11` rows) by more than 20×. With only `2` Dairy samples in the 20% test split, a single error drops Dairy F1 to `0.500`. `Bakery & Cakes` (`7` test samples, F1 `0.714`), `Ice Cream` (`7`), and `Spreads & Sauces` (`8`) also suffer high variance. Note that 3 of 9 holdout errors involve predicting `Chocolates & Sweets` (`2` Bakery & Cakes, `2` Biscuits, `1` Ice Cream, `1` Spreads & Sauces) because `sugar`/`milk solids`/`cocoa` vocabulary overlaps heavily across Indian sweet snacks.
2. **HFSS Positive-Class Imbalance (`highSodium`):** Only `25.0%` of products exceed `400 mg/100g` sodium (`42/168` test positives). Even with `class_weight="balanced"`, positive precision drops to **0.673** (`16` false positives vs `33` true positives). Accuracy (`85.12%`) masks this high false-alarm rate on moderate-sodium items.
3. **Silent Serving-Size Fallback (`or 100.0`):** In `train_swadwise_models.py`, rows with missing/zero `Serving_Size_g` silently default to `100.0`, assuming nutrients were already logged per 100 g.
4. **Uncalibrated Probability Outputs:** Because all classifiers are trained with `class_weight="balanced"`, predicted probabilities (`categoryConfidence`, `highSugarProb`, `highSatFatProb`, `highSodiumProb`) reflect balanced decision margins rather than true calibrated real-world prevalence.
5. **Vocabulary, OCR, and Domain Scope Limits:**
   - TF-IDF captures only `1,200` (category) and `900` (HFSS) lowercase ASCII alphanumeric unigrams/bigrams (`min_df=2`); rare terms, Hindi transliterations, misspelled OCR tokens, and numeric `%` brackets are discarded.
   - `852` packaged SKUs do not cover regional Indian grocers, seasonal launches, sugar-free/low-sodium reformulations, or fresh staples.
   - In `predictProductInsights()` (`src/lib/trainedModels.ts`), `Sub_Category` is absent during live scan/manual entry, creating a `-1.17` percentage-point holdout (`-3.16` percentage-point CV) drop relative to the reported CSV training score.

---

## 7. Duplicate and Near-Duplicate Products Across Train and Test Sets

Because splits use row-level `train_test_split(..., stratify=...)` without grouping by brand, base product, or ingredient list, **exact duplicates and near-duplicate product variants do appear across the train and test sets**:

- **Full-Dataset Duplication:** Across `852` rows, only `843` `(Brand_Name, Item name)` pairs and `843` `Ingredients` strings are unique (`9` exact duplicates exist in the raw CSV).
- **Category Holdout Leakage (`n = 171` test rows vs `681` train rows):**
  - **2 / 171 (`1.2%`)** test items have an **identical** normalized document string (`name + brand + sub_cat + ingredients`) in the training set (`Sweet Karam Coffee Andhra Spicy Murukku Namkeen Snacks`, `Raw Pressery Valencia Orange Fruit Juice`).
  - **6 / 171 (`3.5%`)** share an exact normalized `(Brand_Name, Item name)` pair across train and test; **3 / 171 (`1.8%`)** share an exact normalized `Ingredients` string.
  - **14 / 171 (`8.2%`)** have TF-IDF cosine similarity `>= 0.90` against a training row (`35 / 171` or `20.5%` at `>= 0.80`), mostly flavour/pack variants from the same brand sharing near-identical ingredient lists:
    - *Didier & Frank Orange Dark CHOCOLATE BAR* (test) ↔ *Didier & Frank 85% Dark CHOCOLATE BAR* (train), cosine sim `0.973`
    - *Bombay Banta Lemon Soda Soft Drink* (test) ↔ *Bombay Banta Kala Khatta Soft Drink* (train), cosine sim `0.962`
    - *CandyVille Froot Fab Flavoured Candy - Blueberry* ↔ *CandyVille Mint Mello Flavoured Candy - Peppermint*, cosine sim `0.951`
    - *Hershey's Exotic Dark Pomegranate Chocolate* ↔ *Hershey's Exotic Dark Blueberry And Acai Chocolate Share Bag*, cosine sim `0.944`
    - *Nescafe Ready To Drink Coffee Intense Cafe Cappucino* ↔ *Iced Latte*, cosine sim `0.939`
    - *Gatorade Blue Bolt Zero Sugar Energy Drink* ↔ *Gatorade Lemon Zero Sugar Energy Drink*, cosine sim `0.938`
- **HFSS Holdout Overlap (`n = 168` test rows vs `668` train rows):**
  - Exact normalized `Ingredients` matches between train and test occur on **4/168** (`highSugar`), **3/168** (`highSatFat`), and **4/168** (`highSodium`) rows, while **11–13/168 (`6.5%–7.7%`)** test rows exhibit TF-IDF cosine similarity `>= 0.90` with a training formulation.
- **Validation Implication:** Holdout accuracy (`91.23%` category; `85.1%–86.9%` HFSS) reflects **in-distribution performance where brand/flavour siblings exist in training**. Performance on unseen brands or newly photographed consumer items will be lower; future evaluations should enforce `GroupKFold` / group splits keyed by normalized ingredient hash or `(Brand_Name, base_product_name)`.

---

## 8. Why Ingredient-Pattern Advisories Are Not Equivalent to Measured Nutritional Values

1. **Ingredient Lists Do Not Encode Quantities:** Indian food labels list ingredients in descending order by weight, **not** by grams per 100 g. A biscuit listing `Sugar` 2nd might contain `22 g/100g` sugar, while a tomato sauce or masala pouch listing `Sugar` or `Iodised salt` 2nd/3rd may contain vastly more or less depending on moisture and seasoning concentration. Bag-of-words TF-IDF cannot tell `1.5% salt` from `4.5% salt`—which explains why `highSodium` precision is only **0.673** (`16` false positives out of `49` predicted positives in holdout).
2. **Threshold Classification Is Not Nutrient Measurement:** The HFSS estimators predict coarse binary alignment (`>10 g` sugar, `>4 g` saturated fat, `>400 mg` sodium per 100 g) learned from noisy crowdsourced averages. Predicting `highSugarProb = 78%` means *"similar word patterns in 836 Indian SKUs often exceeded 10 g/100g sugar"*—it **never** tells you whether a product actually has `11 g` or `38 g` of sugar, or whether a "Zero Sugar" sweetener variant (e.g., *Gatorade Zero Sugar* with sucralose/citric acid) actually has `0 g` sugar.
3. **Unweighted N-grams Break Under OCR Errors or Reformulations:** If on-device OCR drops `"no added"` before `"sugar"`, swaps `"INS 322"`, or reads only part of a curved wrapper, TF-IDF shifts probabilities substantially without any quantitative nutrition table proof.
4. **How Swadwise Enforces This Distinction in Code:**
   - **Never invents numbers:** `predictProductInsights()` returns only `predictedCategory`, `categoryConfidence`, and `hfssSignals` probabilities. It **never** writes into `Product.nutrition` (`energy`, `sugar`, `satFat`, `sodium`, `fibre`, `protein` stay `null` unless parsed from the nutrition table or verified catalogue).
   - **Withholds incomplete scores:** `calculateScore()` in [`src/lib/score.ts`](../src/lib/score.ts) returns `null` (`"Not enough nutrition data"`) if any required nutrient is `null`—ingredient predictions are never substituted to compute a score.
   - **Advisory UI copy only:** [`src/App.tsx`](../src/App.tsx) surfaces HFSS signals only at `>= 65%` probability under the heading **"Trained ingredient-pattern advisory"** with the explicit caveat: *"Based on 852 Indian SKUs, this ingredient mix frequently aligns with… Verify actual numbers in the Nutrition tab or pack."* It must never be displayed as verified sugar, saturated fat, or sodium content.
