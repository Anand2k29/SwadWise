# Swadwise — Packaged-Food Label Intelligence (Prototype v0.1.0)

**Swadwise** is a mobile-first Progressive Web App (PWA) built to help consumers in India read, verify, and compare packaged-food labels without jargon, hidden guesswork, or misleading marketing halos.

Built with **React 18, TypeScript, Vite, and Cloudflare Workers Static Assets** (with full **Cloudflare Pages Functions** parity), Swadwise combines multi-pass barcode scanning, **Swadwise Label X-Ray** (multi-provider Vision AI + on-device PaddleOCR/Tesseract fallback), an **852-SKU normalized Indian packaged-food catalog**, lightweight **on-device `scikit-learn` ML inference**, and a bilingual **English/Hindi** experience.

> [!IMPORTANT]
> **Prototype & Data-Trust Notice**
> - Swadwise v0.1.0 is an exploratory prototype, **not** medical advice, clinical nutrition software, or an official **FSSAI** rating.
> - Missing nutrition values remain `null` (never converted to `0`), and scores are withheld when required nutrients are unavailable.
> - Allergen detections and declarations are assistive only and **never** guarantee allergen safety—always verify the physical pack.
> - Barcode decoding, catalogue matching, and exact-variant confirmation are tracked separately.

---

## Key Capabilities

### 1. Multi-Pass Barcode Scanner & 3-Stage Verification
- **Camera, Image Upload & Manual Entry:** HD `getUserMedia` stream with continuous autofocus, native `BarcodeDetector` (when supported), and multi-pass `@zxing/browser` decoding (ROI contrast stretching, Otsu adaptive binarization, and 90° rotation) plus `Snap & Deep-Scan` and `Read Label Instead` controls.
- **Image Upload Parity:** Supports `JPG`, `PNG`, `WEBP`, and `SVG` barcode files (including printable synthetic test barcodes at `/test-barcodes/`).
- **Lookup Pipeline (`GET /api/product/:barcode`):** Checks the local demo catalogue first, then falls back to the **Open Food Facts v2 API**, and prompts the user to confirm the exact pack size, flavour, and variant on hand.

### 2. Swadwise Label X-Ray (Hybrid Cloud Vision + On-Device OCR)
- **Multi-Provider Edge Vision Waterfall (`POST /api/ocr/extract`):** Automatically uses whichever free-tier key/binding is configured on Cloudflare (`GEMINI_API_KEY` → `GROQ_API_KEY` → `OPENROUTER_API_KEY` → Cloudflare Workers AI `env.AI` with Llama 3.2 11B Vision primary and timeout guards) using a strict transcription-only prompt (`null` for unreadable fields).
- **Fast On-Device Fallback (`src/lib/ocrEngine.ts`):** Pre-warms official **`@paddleocr/paddleocr-js` (PP-OCRv5 ONNX/WASM)** when opening the Label X-Ray tab, reconstructs table rows spatially (`reconstructOcrRows`), caches unreachable ONNX CDN state per session so repeat scans skip directly to contrast-preprocessed **`Tesseract.js`**, and enforces client-side fetch timeouts (`10s` barcode / `14s` Cloud Vision).
- **Visual X-Ray Output & Resilience:** Displays a plain-English verdict banner + read-aloud (`en-IN` / `hi-IN`), rotatable label thumbnail (`Rotate 90°`), traffic-light nutrient gauges per 100 g/ml, **First-3 Ingredients** spotlight, bilingual **Indian `INS` additive & hidden-sugar pills**, distinct inline error/success banners, file-type/size validation, and an `AppErrorBoundary` recovery screen.

### 3. Indian Food ML Models & 852-SKU Catalog (`scripts/train_swadwise_models.py`)
Trained on `packaged_foods_india.csv` (852 Indian packaged SKUs) and `indian_food.csv` (255 Indian dishes) and exported to lightweight browser JSON (`src/data/trainedModel.json` + `src/data/indianCatalog.json`):
- **Indian Grocery Category Classifier:** TF-IDF (unigrams/bigrams) + balanced Logistic Regression across 9 categories (**91.23%** 80/20 holdout accuracy; **91.79% ± 0.97%** 5-fold CV).
- **Ingredient-Pattern HFSS Advisories:** Estimates `>10 g` sugar (**85.71%**), `>4 g` saturated fat (**86.90%**), and `>400 mg` sodium (**85.12%**) patterns from ingredients text alone (advisory only—never fabricates numbers).
- **Search & Better Indian Swaps:** Instant search across 852 normalized Indian products by name/brand, category nutrition median comparisons, and `findHealthierSwaps` alternatives.

### 4. Personal Food Lens, Smart Basket & Accessibility
- **Personal Food Lens:** Custom nutrition/ingredient priorities (`Lower added sugar`, `Lower sodium`, `More fibre`, `Palm oil`, `Artificial sweeteners`, `Added colours`, `Gelatin`) flagged separately from the universal prototype score.
- **Smart Basket:** `localStorage`-persisted basket showing dynamic highlights, unconfirmed pack reminders, and average scores across complete items only.
- **English & Hindi Support:** Bilingual UI navigation, bilingual `INS` additive explanations (`src/data/indianAdditives.ts`), and `en-IN`/`hi-IN` browser speech read-aloud.

---

## Architecture

```text
Browser / PWA (React + TypeScript + Vite)
 ├── Barcode Scanner (src/lib/barcodeScanner.ts) ──► Native BarcodeDetector + ZXing multi-pass
 ├── Label X-Ray OCR (src/lib/ocrEngine.ts)       ──► Cloud Vision Waterfall / PaddleOCR v5 / Tesseract.js
 ├── Trained ML & 852-SKU Search (src/lib/trainedModels.ts)
 └── Same-Origin API Client (src/lib/api.ts)
        │
        ▼
Cloudflare Worker (worker/index.ts)  [Pages parity in functions/api/]
 ├── GET  /api/health
 ├── GET  /api/product/:barcode ──► Demo Catalogue ──► Open Food Facts v2
 ├── POST /api/ocr/extract      ──► Gemini / Groq / OpenRouter / Workers AI (env.AI)
 └── ASSETS binding             ──► Vite SPA build (dist/)
```

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js 20+** (tested on Node `v22.19.0`) & **npm 10+**
- *(Optional, only for re-running ML training)* **Python 3.10+** with `scikit-learn`, `numpy`, `opencv-python`

### 1. Install & Run
```powershell
npm install
npm run cf:dev
```
Open the Wrangler URL (typically `http://127.0.0.1:8787`).
- Visit `/test-barcodes/` on a second screen or upload the SVG files from `public/test-barcodes/` via **Scan image**.
- For Vite hot-reload alongside Wrangler (`npm run dev` on port `5173`), `vite.config.ts` proxies `/api/*` to `http://127.0.0.1:8787`.

### 2. Build & Test
```powershell
npm run build   # Typechecks src/ + worker/ and builds dist/
npm test        # Runs unit tests in tests/core.test.ts
```

### 3. Retrain ML Models (Optional)
Download Kaggle datasets into `dataset/` (see `dataset/README.md`) and run:
```powershell
python scripts/train_swadwise_models.py
```

---

## Environment Variables & Deployment

No paid API keys are required to run the app locally (`Open Food Facts` needs no key; on-device OCR works without cloud keys). To enable **Cloud Vision OCR** and deploy to Cloudflare:

1. Store local CLI tokens in `.env` (gitignored; see `.env.example`):
   - `CLOUDFLARE_API_TOKEN` (for `npm run deploy`)
   - Optional Vision AI secrets (set on Cloudflare via `npx wrangler secret put <NAME>` or **Cloudflare Dashboard → Worker → Settings → Variables and Secrets**):
     - `GEMINI_API_KEY` (Google AI Studio free tier)
     - `GROQ_API_KEY` (Groq free tier)
     - `OPENROUTER_API_KEY` (OpenRouter free vision tier)
2. Deploy to Cloudflare Workers + Static Assets (`wrangler.jsonc` preserves Dashboard variables via `"keep_vars": true`):
   ```powershell
   npm run deploy
   ```
3. Verify `https://<your-worker>.workers.dev/api/health` returns `ok: true` and lists active `visionProviders`.

For full deployment instructions (Workers and Pages), see [`docs/CLOUDFLARE_DEPLOY.md`](docs/CLOUDFLARE_DEPLOY.md).

---

## Project Structure & Documentation

| Path | Purpose |
|---|---|
| [`src/`](src/) | React UI (`App.tsx`), scanner, Label X-Ray OCR, ML inference, scoring heuristic, and additive decoder |
| [`worker/`](worker/) | Cloudflare Worker entrypoint (`index.ts`) and Vision AI waterfall (`ocrVision.ts`) |
| [`functions/api/`](functions/api/) | Cloudflare Pages Functions parity routes (`/api/health`, `/api/product/:barcode`, `/api/ocr/extract`) |
| [`scripts/`](scripts/) | `scikit-learn` training, 852-SKU catalog builder, and barcode benchmark (`train_swadwise_models.py`) |
| [`tests/`](tests/) | Automated unit tests (`core.test.ts`) |
| [`docs/`](docs/) | Setup (`LOCAL_SETUP.md`), deployment (`CLOUDFLARE_DEPLOY.md`), testing (`TESTING.md`), ML validation (`ML_VALIDATION.md`), and safety (`DATA_SAFETY.md`) |

Before modifying code, review [`AGENTS.md`](AGENTS.md) and [`docs/DATA_SAFETY.md`](docs/DATA_SAFETY.md).
