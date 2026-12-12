# Swadwise — Packaged-Food Label Intelligence & Smart Grocery Companion

> **"Don't just scan your food. Understand it."**  
> Built by **Team UNKNOWNs** for **Grab The Tech Hackathon** · **Live Prototype:** [swadwise.collegee.workers.dev](https://swadwise.collegee.workers.dev/) · **Source:** [github.com/Anand2k29/SwadWise](https://github.com/Anand2k29/SwadWise)

Swadwise is a mobile-first Progressive Web App (PWA) built to help everyday consumers in India read, verify, and compare packaged-food labels without jargon, misleading front-of-pack marketing claims, or guesswork.

> [!IMPORTANT]
> **Prototype & Data-Trust Guardrails**
> - Swadwise v0.1.0 is an exploratory decision-support prototype — **not** medical advice, clinical nutrition software, or an official **FSSAI** grade.
> - Missing nutrition values remain strictly `null` (never converted to `0`), and scores are withheld (`"Not enough nutrition data"`) whenever required fields are absent.
> - Ingredient-pattern ML advisories (`>10 g` sugar, `>4 g` saturated fat, `>400 mg` sodium per `100 g`) are heuristic alerts only — **never** verified nutrient measurements.
> - Allergen keyword highlights are assistive only and **never** guarantee allergen safety; always verify the physical packet.

---

## 1. The Problem

Consumers buy packaged food every day, yet understanding what is actually inside a packet remains difficult:

1. **Complex food labels:** Long chemical names, `INS` additive codes (`500(ii)`, `322`, `223`), and per-serve vs. per-100 g tables are hard to decode in a store aisle.
2. **Confusing front-of-pack claims:** Front labels like *"High Protein"*, *"No Added Sugar"*, or *"Multigrain"* rarely tell the complete nutritional story.
3. **Difficult comparisons:** Comparing products across brands, pack sizes, and inconsistent serving sizes requires mental math.
4. **Disconnected workflows:** Shoppers lack a single, plain-language tool that connects product identification, label reading, personal dietary goals, and whole-basket decisions.

> **The problem isn't the lack of information — it's the lack of understandable, reliable, and actionable information.**

---

## 2. Our Solution — Swadwise

**Swadwise** goes beyond simple barcode scanning by uniting four connected pillars inside an installable **English & Hindi PWA**:

| Pillar | What It Does |
|---|---|
| **01. Product Scanner** | Identifies packaged food via live mobile/desktop camera (`BarcodeDetector` + multi-pass `@zxing/library`), image upload (`JPG`/`PNG`/`WEBP`/`SVG`), manual barcode entry, or 852-SKU instant search — while **separating barcode decode, catalogue match, and exact pack/variant confirmation**. |
| **02. Label X-Ray (Hybrid OCR + Vision AI)** | Extracts ingredients, nutrition per `100 g / 100 ml`, and allergen keywords from back-of-pack photos using a Cloud Vision AI waterfall (`Gemini` → `Groq` → `OpenRouter` → `Cloudflare Workers AI`) or automatic on-device OCR (`@paddleocr/paddleocr-js` PP-OCRv5 + contrast-preprocessed `Tesseract.js`). |
| **03. Personal Food Lens** | Evaluates labels against user priorities (*Lower added sugar*, *Lower sodium*, *More fibre*, *More protein*, *Avoid palm oil / artificial sweeteners / added colours / gelatin*) **without altering the universal product score**. |
| **04. Smart Basket** | Aggregates insights across products added to the shopper's basket — highlighting high-sugar/sodium items, high-fibre staples, unconfirmed variants, and complete-data averages. |

---

## 3. How Our Solution Works

Swadwise connects a **7-step consumer decision pipeline** from a physical food packet to an informed choice:

1. **Capture / Upload:** Scan a barcode with the rear camera, snap/upload a back-of-pack photo, search the Indian catalog, or enter details manually.
2. **Identify & Confirm Variant:** Query local Indian fixtures + **Open Food Facts v2**, then ask the user to confirm the exact pack size, flavour, and variant on hand.
3. **Extract Text & Tables:** Reconstruct spatial nutrition table rows and ingredient lists via Cloud Vision AI or on-device WASM OCR (`Rotate 90°` + editable draft fields).
4. **Analyse:** Run `scikit-learn` TF-IDF + Logistic Regression classification (`9` Indian grocery categories), deterministic nutrient rule checks, and a bilingual English/Hindi `INS` additive decoder.
5. **Personalise:** Overlay Personal Food Lens alerts independently of the neutral prototype score (`0–100`, withheld if incomplete).
6. **Connect to Smart Basket:** Track basket-wide nutrition balance, unconfirmed items, and lower-sugar/higher-fibre alternatives in the same category (`findHealthierSwaps`).
7. **Understand & Decide:** Present a plain-English verdict banner readable by both a 16-year-old and a 70-year-old, with one-tap `en-IN` / `hi-IN` voice read-aloud (`speechSynthesis`).

```text
Browser / PWA (React 18 + TypeScript + Vite)
 ├── Barcode Input  ──► Camera (facingMode: environment) / File Upload / Manual
 │                        └── Native BarcodeDetector + ZXing (GlobalHistogram, Hybrid, Otsu, 90° Rot)
 ├── Label X-Ray    ──► Compress & send OR On-Device PaddleOCR v5 (ONNX/WASM) -> Tesseract.js
 ├── Indian ML/NLP  ──► Trained TF-IDF + LogReg (9 Categories + HFSS Signals) & INS Decoder
 └── Same-Origin API (src/lib/api.ts with AbortController timeouts)
        │
        ▼
Cloudflare Workers + Static Assets (worker/index.ts | Pages parity in functions/api/)
 ├── GET  /api/health
 ├── GET  /api/product/:barcode  ──► Local Fixtures ──► Open Food Facts v2 (null-safe)
 ├── POST /api/ocr/extract       ──► Gemini ──► Groq ──► OpenRouter ──► Workers AI (env.AI)
 └── env.ASSETS                  ──► Vite SPA & PWA Shell (dist/)
```

---

## 4. Why Swadwise? (Audience & Competitive Differentiation)

### Target Users
- **Health-conscious families:** Checking everyday snacks, biscuits, cereals, and drinks for hidden sugars, palm oil, and sodium.
- **Fitness-conscious consumers:** Tracking protein, energy, and saturated fat across brands without misleading front-pack halos.
- **Dietary-priority shoppers:** Quickly screening ingredients for allergens, artificial sweeteners, gelatin, or preservatives.
- **Everyday Indian consumers:** Browsing familiar Indian snacks/namkeen/biscuits with plain-language insights in **English and Hindi**.

### Comparison with Existing Platforms

| Platform | What It Offers | How Swadwise Differentiates |
|---|---|---|
| **TruthIn** | Barcode scanning, health ratings, personal goals | Combines barcode scan **+** Label X-Ray OCR when barcodes are unlisted **+** explicit pack/variant confirmation. |
| **LabelSaaf** | Label-photo analysis and explainable ratings | Connects label extraction directly to an Indian 852-SKU catalog, Personal Food Lens, and whole-basket comparison. |
| **Yuka** | Barcode grades and alternatives | Built **Indian-first** (`INS` codes, hidden sugars, regional biscuits/namkeen benchmarks, English/Hindi navigation & TTS). |
| **Open Food Facts** | Open database and scanner | Adds consumer-friendly plain-English verdicts, ML category/swap suggestions, and strict missing-data score protection. |

---

## 5. Uniqueness & Key Innovations

1. **Anti-Guesswork Data-Trust Architecture:** Never silently turns missing values into `0`, never conflates a decoded barcode with an exact-variant confirmation, and displays transparent source/confidence status on every record.
2. **Dual-Path Label X-Ray OCR:** Works both with zero-cost on-device open-source OCR (`@paddleocr/paddleocr-js` PP-OCRv5 WASM with background warm-up and per-session `Tesseract.js` fallback) and serverless Vision LLMs via Cloudflare Workers — resilient even on glossy pouches or poor connectivity.
3. **Plain-Language Readability (Ages 16 to 70):** Converts raw milligrams/grams into relatable takeaways (e.g., teaspoon equivalents of sugar, First-3 Ingredients rule, high-contrast traffic-light gauges, and `en-IN`/`hi-IN` speech read-out).
4. **Indian Packaged-Food Context:** Normalizes `852` Indian grocery SKUs per `100 g` with quartile benchmarks (`p25`/`median`/`p75`), category swap recommendations, and bilingual `INS` additive decoding (`INS 500`, `INS 322`, `INS 223`, palm oil variants, invert syrup/maltodextrin aliases).

---

## 6. Dataset, AI/ML Methodology & Validation

Trained offline via [`scripts/train_swadwise_models.py`](scripts/train_swadwise_models.py) and exported to lightweight browser JSON ([`src/data/trainedModel.json`](src/data/trainedModel.json), `228,794` bytes) + catalog index ([`src/data/indianCatalog.json`](src/data/indianCatalog.json), `521,402` bytes):

- **Primary Training Dataset:** `jocelyndumlao/indian-packaged-foods-nutritional-composition` (`852` Indian packaged SKUs, **CC BY 4.0** per dataset README), alongside auxiliary culinary frequency mining from `indian-food-101` (`255` dishes) and an offline `11`-image OpenCV barcode benchmark (`9/11` full-frame decode).
- **Category Classifier (`9` Indian grocery categories):** TF-IDF (`1,200` unigrams/bigrams) + balanced Logistic Regression:
  - **80/20 Stratified Holdout (`n = 171`):** **91.23%** accuracy (Macro-F1: **0.857**; **90.06%** without `Sub_Category` to match live UI input).
  - **Leakage-Free 5-Fold CV (`Pipeline`):** **91.31% ± 0.94%** accuracy (Macro-F1: **0.888 ± 0.022**).
- **Ingredient-Pattern HFSS Advisory Models (`n = 836` complete-nutrition subset):**
  - `highSugar` (`>10 g/100g`): **85.71%** holdout accuracy (`F1 = 0.881`) · **85.52%** 5-fold CV
  - `highSatFat` (`>4 g/100g`): **86.90%** holdout accuracy (`F1 = 0.882`) · **84.81%** 5-fold CV
  - `highSodium` (`>400 mg/100g`): **85.12%** holdout accuracy (`F1 = 0.725`, precision `0.673`) · **85.64%** 5-fold CV
- **Honest Validation Caveats:** Severe class imbalance (`20.5:1` between `Chocolates & Sweets` `226` and `Dairy` `11`), flavor-variant near-duplicates across random train/test splits (`14/171` at TF-IDF cosine `>= 0.90`), and non-quantitative ingredient lists mean these ML signals are **early benchmarks and advisory flags only**.

Full confusion matrices, per-class P/R/F1, duplicate audit, and limitations are documented in [`docs/ML_VALIDATION.md`](docs/ML_VALIDATION.md).

---

## 7. Scalability & Practical Feasibility

| Dimension | Assessment | Details |
|---|---|---|
| **Build Feasibility** | **High** | End-to-end React PWA, Worker APIs, multi-pass scanner, hybrid OCR, and ML inference are implemented and passing `npm run build` and automated tests (`8/8`). |
| **Infrastructure Scalability** | **High** | Hosted on **Cloudflare Workers + Static Assets** with global edge caching, `no-store` `/api/*` routing, on-device browser ML/OCR inference (zero GPU server cost per basic lookup), and `AbortController` timeout resilience. |
| **Data Scalability** | **Medium** | Scaling from `852` curated SKUs + Open Food Facts to reliable nationwide Indian coverage requires persistent versioned storage (`D1`), packaging photo evidence (`R2`), and human moderation workflows. |
| **Real-World Readiness** | **Prototype Stage** | Pixel-level EAN-13 SVG and sample camera-photo decoding are verified in automated scripts; physical Android Chrome / iOS Safari live camera testing across varying lighting and curved pouches remains to be completed in [`docs/TESTING.md`](docs/TESTING.md). |

---

## 8. Technology Stack

| Layer | Technologies Used |
|---|---|
| **Frontend & PWA** | React 18, TypeScript, Vite 6, Lucide Icons, Web Speech API (`speechSynthesis`), `ErrorBoundary` + Same-Origin Service Worker (`public/sw.js`) |
| **Barcode Scanning** | Native `BarcodeDetector` API + `@zxing/browser` / `@zxing/library` (`GlobalHistogramBinarizer`, `HybridBinarizer`, contrast stretch, Otsu thresholding, `InvertedLuminanceSource`, 90° rotation) |
| **OCR & Vision AI** | On-device `@paddleocr/paddleocr-js` (PP-OCRv5 ONNX/WASM) + `Tesseract.js` fallback; Edge Vision Waterfall (Gemini, Groq Llama Vision, OpenRouter, Cloudflare Workers AI) |
| **Machine Learning** | `scikit-learn` (`TfidfVectorizer` + balanced `LogisticRegression`), `numpy`, exported pure-TS inference (`src/lib/trainedModels.ts`) |
| **Backend & Edge Hosting** | Cloudflare Workers (`worker/index.ts`), Static Assets (`wrangler.jsonc`), Cloudflare Pages Functions parity (`functions/api/`), Open Food Facts v2 API |
| **Testing & Tooling** | Node native test runner (`node:test` + `esbuild`), strict `tsc`, Wrangler local runtime verification (`wrangler dev --local`) |

---

## 9. Future Scope

- **Phase 1 — Field Stabilization:** Complete multi-device physical Android/iOS camera validation, low-light/glare OCR evaluation sets, and expand test reports.
- **Phase 2 — Trusted Data Foundation:** Wire **Cloudflare D1** for versioned product & formulation records (`product change intelligence`), **Cloudflare R2** for packaging photo evidence with DPDP consent controls, and a human verification/correction moderation queue.
- **Phase 3 — Ecosystem & Vernacular Scale:** Expand beyond English/Hindi to regional Indian languages and voice queries, side-by-side category comparison flows, quick-commerce/grocery integrations, verified Open Food Facts ODbL write-back, and FSSAI front-of-pack threshold alignment reviewed with nutrition experts.

---

## 10. Quick Start & Deployment

### Prerequisites
- **Node.js 20+** (verified on `v22.19.0`) & **npm 10+**
- *(Optional, for retraining ML artifacts only)* **Python 3.10+** with `scikit-learn`, `numpy`, `opencv-python`

### Local Development
```powershell
npm install
npm run cf:dev
```
Open the Wrangler local URL (typically `http://127.0.0.1:8787`). Open `/test-barcodes/` on a second screen or upload test SVGs from `public/test-barcodes/`. For Vite HMR (`http://127.0.0.1:5173`), run `npm run dev` alongside Wrangler (`vite.config.ts` proxies `/api/*` to port `8787`).

### Build & Automated Tests
```powershell
npm run build   # Typechecks src/ + worker/ and bundles dist/
npm test        # Runs unit, API route, ML, and pixel-level barcode tests (8/8)
```

### Cloudflare Deployment
No paid API keys are required to run the app (`Open Food Facts` and on-device OCR work out of the box). For **Cloud Vision OCR** and deployment:
1. Copy `.env.example` to `.env` for local tokens (`CLOUDFLARE_API_TOKEN`).
2. Add optional free-tier Vision secrets to your Worker runtime (`npx wrangler secret put GEMINI_API_KEY` / `GROQ_API_KEY` / `OPENROUTER_API_KEY`) or Cloudflare Dashboard (**Worker → Settings → Variables and Secrets**).
3. Deploy:
   ```powershell
   npm run deploy
   ```
See [`docs/CLOUDFLARE_DEPLOY.md`](docs/CLOUDFLARE_DEPLOY.md) and [`docs/LOCAL_SETUP.md`](docs/LOCAL_SETUP.md) for detailed guides.

---

## 11. Repository Structure & Team

| Path | Purpose |
|---|---|
| [`src/`](src/) | React PWA UI (`App.tsx`), camera/upload barcode decoder, Label X-Ray OCR, ML inference, scoring & additive decoder |
| [`worker/`](worker/) | Cloudflare Worker API (`index.ts`) and Vision AI waterfall (`ocrVision.ts`) |
| [`functions/api/`](functions/api/) | Cloudflare Pages Functions parity endpoints |
| [`scripts/`](scripts/) | `scikit-learn` training, 852-SKU normalization, and barcode benchmark (`train_swadwise_models.py`) |
| [`tests/`](tests/) | Automated regression suite (`core.test.ts`) |
| [`docs/`](docs/) | [`LOCAL_SETUP.md`](docs/LOCAL_SETUP.md), [`CLOUDFLARE_DEPLOY.md`](docs/CLOUDFLARE_DEPLOY.md), [`TESTING.md`](docs/TESTING.md), [`ML_VALIDATION.md`](docs/ML_VALIDATION.md), [`DATA_SAFETY.md`](docs/DATA_SAFETY.md) |

### Team UNKNOWNs (Grab The Tech Hackathon)
| Member | Role |
|---|---|
| **Anand Minejes** | Team Lead & Product Strategy |
| **Jyotasana** | AI / ML Development |
| **Jeel Raithatha** | OCR & Computer Vision |
| **Bhoomika Rai** | Frontend & PWA Development |
| **Aman Dwivedi** | Backend & API Integration |
| **Yaashi Singh** | Research, Testing & Validation |
