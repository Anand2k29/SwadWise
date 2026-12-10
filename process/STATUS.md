# Current status — 0.1.0

**Last updated:** 10 Dec 2026

## Implemented and verified in code/build
- React + TypeScript + Vite mobile-first PWA shell (`npm run build` passes with zero TypeScript or Vite errors as of 10 Dec 2026).
- Automated unit test suite (`npm test` via `tests/core.test.ts` — 6/6 tests passing as of 10 Dec 2026) covering `calculateScore`, `scoreLabel`, `reconstructOcrRows`, `parseNutritionLabelText`, trained Indian ML inference (`predictProductInsights`, `searchIndianCatalog`, `getCategoryBenchmark`, `explainIngredients`), and `worker/index.ts` routes.
- Trained Indian packaged-food ML models (`scripts/train_swadwise_models.py` -> `src/data/trainedModel.json` + `src/lib/trainedModels.ts`): 9-class TF-IDF + LogisticRegression category classifier (`91.23%` holdout accuracy, `91.79%` 5-fold CV) and ingredient-pattern HFSS signal estimators (`highSugar` `85.71%`, `highSatFat` `86.90%`, `highSodium` `85.12%`).
- Searchable 852-SKU normalized Indian packaged food catalog (`src/data/indianCatalog.json`), category nutrition medians, and bilingual English/Hindi Indian `INS` additive decoder (`src/data/indianAdditives.ts`). See `process/MODEL_REPORT.md` for full metrics and barcode benchmark (`9/11` full-frame OpenCV decode on `dataset/ocr-barcodes-detection`).
- Responsive desktop sidebar and mobile bottom navigation across 6 screens (`home`, `scan`, `basket`, `insights`, `alerts`, `profile`).
- Live barcode camera scanning via `@zxing/browser` (with `TRY_HARDER` + `EAN_13`, `EAN_8`, `UPC_A`, `UPC_E`, `CODE_128` hints and clean stream release), **plus** barcode-from-image upload (`decodeFromImageUrl`) and manual barcode entry.
- Separate tracking of barcode decode, catalogue match (`prototype-catalogue`, `open-food-facts`, `user-entered`), and explicit user **exact pack & variant confirmation** inside Product Detail and Smart Basket.
- Cloudflare Worker API routes (`/api/health`, `/api/product/:barcode`, `/api/ocr/extract`) with validation, local demo catalogue check, Open Food Facts v2 fallback (preserving missing values as `null`, with `salt_100g` -> `sodium` conversion fallback when `sodium_100g` is absent), and optional Cloudflare Workers AI `AI` binding.
- Vite dev proxy (`/api` -> `http://127.0.0.1:8787`) in `vite.config.ts` so `vite` and `wrangler dev` work cleanly together.
- Label photo upload/camera capture upgraded to **Swadwise Label X-Ray**: multi-provider Cloud Vision Waterfall (`worker/ocrVision.ts`: Gemini -> Groq -> OpenRouter -> Cloudflare Workers AI with auto Meta license agreement) + on-device `@paddleocr/paddleocr-js` (matched `1.24.3` WASM + 10s/12s timeout) + `Tesseract.js` fallback, visual traffic-light nutrient gauges, First-3 Ingredients spotlight, Rotate 90°, and collapsible raw OCR editor.
- Fixed upload bugs (`loadFileAsImage` + white-padded canvas for SVGs/transparent PNGs instead of `createImageBitmap`, and resetting `e.target.value = ''` for repeated uploads), restricted `public/sw.js` (`swadwise-shell-v2`) strictly to same-origin requests, and added `Snap & Deep-Scan` + `Read Label Instead` + `findHealthierSwaps` Indian category alternatives.
- Product detail sheet with overview, ingredients, nutrition tabs, `null`-safe score display, and browser speech synthesis read-aloud (`en-IN` / `hi-IN`).
- Dynamic basket snapshot insights reflecting actual items in the basket, unconfirmed pack count, and incomplete-nutrition items.
- Local browser persistence (`localStorage`) for basket, Food Lens preferences, and EN/HI language.
- PWA manifest, custom icon, reference image, Cloudflare Worker static asset config (`wrangler.jsonc`), Pages Functions compatibility routes (`functions/api/` including `/api/ocr/extract`), and 5 synthetic EAN-13 test barcode SVGs at `/test-barcodes/`.
- Verified `wrangler deploy --dry-run` (`env.ASSETS` + `env.AI` bindings, 19 static assets, 10.32 KiB Worker upload) and strict TypeScript check across `functions/api/*.ts`.

## Must test on the developer's machine/device (NOT YET VERIFIED)
- `npm run cf:dev` live local Worker + SPA test in browser (`http://localhost:8787`).
- Browser camera permissions on HTTPS or localhost.
- Physical barcode scanning on at least one Android phone and desktop webcam across EAN-13, EAN-8, and UPC-A; record device, format, and decode vs match outcome below once tested.
- Live Open Food Facts external barcode lookup over the internet.
- Label OCR using real photos of curved/glossy Indian packaged-food panels.
- Cloudflare Worker deployment (`npx wrangler login` -> `npm run deploy`).

## Known limitations / not production ready
- No login, persistent cloud user profile, D1 database, R2 image storage, admin verification console, or scan history sync yet (`process/database-schema.sql` is a Phase 2 blueprint).
- Demo product nutrition values and score values are illustrative test fixtures, not reviewed product claims.
- Open Food Facts availability/completeness varies; external records are marked `partial` and require user variant confirmation.
- `Tesseract.js` can struggle on curved pouches, low light, or dense multi-column nutrition grids (Phase 2 recommends upgrading to `@paddleocr/paddleocr-js` PP-OCRv5/v6 WASM).
- Hindi currently localizes primary navigation, selected labels, and speech read-out; full bilingual ingredient glossary and alerts are future work.
- Voice conversational assistant, live recall alerts, and FSSAI licence verification are not implemented.

## Device & browser test log
*(Record real test runs here — do not mark camera/OCR features verified until tested on actual hardware.)*

| Date | Device & Browser | Test / Barcode Format | Result (Decode / Match / Notes) |
|---|---|---|---|
| 2026-12-10 | Windows dev environment (automated) | `npm run build` & `npm test` (5 unit tests) | Passed cleanly. |
| 2026-12-10 | Windows laptop webcam + Chrome (`127.0.0.1:8787`) | EAN-13 curved snack pouch (`8906004560774`) | **Failed to decode** on initial `decodeFromVideoDevice` (default low-res/500ms raw frame + glossy/curved pack glare). Upgraded scanner (`src/lib/barcodeScanner.ts`) to HD `getUserMedia`, native `BarcodeDetector`, 140ms multi-pass ROI + contrast stretching + 90° rotation; re-test pending. |
