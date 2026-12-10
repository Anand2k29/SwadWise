# Work log

## 2026-12-09 — Prototype v0.1 scaffold

### Problem framing
The prototype needs to test the core consumer flow before investing in a production-grade product data platform. The highest-risk interaction is not just reading a barcode: it is correctly identifying the exact packaged product and retrieving trustworthy, current nutrition and ingredient data. The UI therefore distinguishes a barcode decode from a product match and shows data source/confidence.

### Steps taken
1. Chose React + TypeScript + Vite for the mobile-first PWA.
   - Benefit: common stack for local development, Cloudflare deployment and future agent handover.
2. Added a responsive dashboard and navigation for the five user-facing MVP pillars plus basket intelligence.
   - Benefit: makes the whole product flow explorable rather than a single isolated scanner.
3. Added ZXing camera scanning and manual barcode entry.
   - Benefit: camera-first flow with fallback for damaged/unreadable labels or denied permissions.
4. Added a small local demo catalogue and a Worker route that falls back to Open Food Facts.
   - Benefit: deterministic demo tests while still exercising a real external lookup path.
5. Added a label image OCR experiment using Tesseract.js in the browser.
   - Benefit: demonstrates label capture and text extraction without uploading photos to a server; output remains editable and unverified.
6. Added a product report with ingredients, nutrition, source/confidence and a prototype score disclaimer.
   - Benefit: makes the score explainable and makes data quality visible.
7. Added personal food lens, smart alerts, basket review and English/Hindi navigation.
   - Benefit: tests the product concept beyond a barcode lookup.
8. Added browser text-to-speech for a short product summary.
   - Benefit: initial accessibility/voice read-out path; not a full conversational voice assistant.
9. Added Cloudflare Worker static assets config, PWA manifest/service worker, deployment docs and a proposed D1 schema.
   - Benefit: gives the next developer a deployment route and a database starting point without pretending D1 is already connected.
10. Added `process/` and `AGENTS.md` handover instructions.
    - Benefit: future coding agents can identify the stopping point and continue with the intended architecture.

### Verification limitations
The packaging environment could not resolve `registry.npmjs.org`, so dependencies could not be installed here. A complete Vite build and live browser/camera test could not be performed in this environment. This is explicitly not claimed as verified. The first action on the user's machine should be `npm install`, `npm run build`, and the test plan in `docs/TESTING.md`.

### Next step
Install dependencies in a network-enabled environment, fix any compile errors, run `npm run cf:dev`, and test the barcode camera on a physical Android phone. Update `STATUS.md` with actual test evidence before expanding features.
11. Preserved missing external nutrition values as `null` and withheld the prototype score if required fields are missing.
    - Benefit: prevents incomplete product records from looking artificially healthy due to absent values being converted to zero.
12. Added local persistence for basket/preferences/language and a short browser read-aloud action.
    - Benefit: the prototype is more useful between reloads and demonstrates the first voice-accessibility layer.
13. Added Pages Functions equivalents for the health and barcode lookup endpoints.
    - Benefit: keeps a documented Pages deployment path while Workers Static Assets remains the primary recommendation.
14. Added printable synthetic EAN-13 barcode labels with valid check digits and a hosted test sheet.
    - Benefit: the user can test the camera scanner with known codes using a second screen or printout rather than needing real products to match the demo catalogue.
15. Added manual product entry for barcode failures and a way to attach reviewed OCR text to an unverified product record.
    - Benefit: supports products with hidden/damaged barcodes or missing catalogue matches while keeping unknown nutrition fields explicitly unknown.


## 2026-12-10 — Build stabilization, OCR parser upgrade, and market/feasibility research

### What changed
1. Fixed TypeScript build blockers in `src/App.tsx`:
   - Removed nonexistent `BrowserMultiFormatReader.reset()` call and replaced with `controlsRef.current?.stop()` + `BrowserCodeReader.releaseAllStreams()` using `IScannerControls`.
   - Added `TRY_HARDER` and retail 1D format hints (`EAN_13`, `EAN_8`, `UPC_A`, `UPC_E`, `CODE_128`), plus `decodeFromImageUrl` image-upload barcode scanning for testing without a webcam.
   - Fixed `null` score UI handling in `ProductDetail` (`(score ?? 0) * 3.6`), `ProductRow`, and `Basket`.
2. Separated **barcode decode -> catalogue match -> exact-variant confirmation**:
   - Updated `src/types.ts`, `worker/index.ts`, `functions/api/product/[barcode].ts`, `src/lib/api.ts`, and `src/App.tsx` so lookup results track `matchType` and require explicit user pack/variant confirmation (`variantConfirmed`).
   - Added `salt_100g` -> `sodium` fallback in Open Food Facts normalization while keeping absent fields strictly `null`.
3. Upgraded on-device open-source OCR (`src/lib/ocrParser.ts`):
   - Added HTML5 Canvas preprocessing (`preprocessLabelImage`: upscaling, grayscale, linear contrast stretching) before `Tesseract.js`.
   - Added deterministic `parseNutritionLabelText()` to extract candidate ingredients, nutrition fields, and allergen keywords into editable review inputs.
4. Added Vite dev `/api` proxy (`vite.config.ts`) to `http://127.0.0.1:8787` and dynamic basket summary highlights (`src/App.tsx`).
5. Added unit test suite (`tests/core.test.ts` + `npm test` script in `package.json`).
6. Added market validation, competitor comparison, feasibility matrix, open-source OCR evaluation (`PaddleOCR` ONNX/WASM, `Robotoff`), and free-tier API guide in `process/MARKET_AND_FEASIBILITY.md`, updating `STATUS.md`, `DECISIONS.md`, `ROADMAP.md`, and `README.md`.

### Verification run (2026-12-10)
- Installed `@paddleocr/paddleocr-js` (`0.4.2`) and configured Vite (`vite.config.ts`) to load ORT WASM via jsDelivr CDN and omit oversized `.wasm` binaries from `dist/` so Cloudflare Workers Static Assets stays under the 25 MiB per-file limit.
- Added `reconstructOcrRows()` in `src/lib/ocrParser.ts`, `src/lib/ocrEngine.ts` (PaddleOCR PP-OCRv5 primary + Tesseract fallback), and `POST /api/ocr/extract` in `worker/index.ts` using Cloudflare Workers AI `AI` binding (`wrangler.jsonc`).
- `npm run build` (`tsc --noEmit -p tsconfig.app.json && tsc --noEmit -p tsconfig.worker.json && vite build`): **passed (exit 0)**.
- `npm test` (`tests/core.test.ts` via `esbuild` + `node`): **5/5 tests passed**.
- Initiated `npx wrangler login` for Cloudflare authentication prior to `npx wrangler deploy`.

### Next step
Run `npm run cf:dev`, test barcode scanning on `/test-barcodes/` and real Indian products using a phone/webcam, test real label photos in the OCR tab, and record findings in `process/STATUS.md`.

### Dataset setup (2026-12-10)
- Created `dataset/` (gitignored except `dataset/README.md`) with `dataset/custom/` for user-supplied datasets and `dataset/ocr-barcodes-detection/` populated via `kagglehub` (`trainingdatapro/ocr-barcodes-detection`).
- Downloaded `jocelyndumlao/indian-packaged-foods-nutritional-composition` (852 rows in `packaged_foods_india.csv`) and `nehaprabhavalkar/indian-food-101` (255 rows in `indian_food.csv`) into `dataset/` via `kagglehub`.
- Trained `scikit-learn` TF-IDF + LogisticRegression models (`scripts/train_swadwise_models.py`) on 852 Indian packaged-food SKUs + 255 Indian dishes and exported lightweight JSON weights (`src/data/trainedModel.json`) + normalized catalog/category benchmarks (`src/data/indianCatalog.json`).
- Added in-app Indian 852-SKU search, ML auto-category & ingredient-pattern advisory (`src/lib/trainedModels.ts`), bilingual EN/HI `INS` additive explanations (`src/data/indianAdditives.ts`), and `process/MODEL_REPORT.md`.
- Fixed deployed upload & OCR issues observed on `swadwise.collegee.workers.dev`: replaced `createImageBitmap` with `loadFileAsImage` + white-padded canvas (`src/lib/imageUtils.ts`) for SVGs/mobile photos, fixed file input reset for repeated uploads, matched `@paddleocr/paddleocr-js` worker WASM to `1.24.3` with 10s/12s timeouts, restricted `public/sw.js` (`swadwise-shell-v2`) to same-origin requests, and added Otsu binarization + `Snap & Deep-Scan` + `Read Label Instead`.
- Added Multi-Provider Edge Vision Waterfall (`worker/ocrVision.ts` supporting `GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, and Cloudflare `AI` binding), **Swadwise Label X-Ray** visual output UI (traffic-light nutrient gauges, First-3 Ingredients rule, additive pills, Rotate 90°), and `findHealthierSwaps` Indian category alternatives.
- Improved Label X-Ray & Product Detail readability for both 16-year-old and 70-year-old users: added plain-English verdict banner + Listen button, `buildPlainEnglishTakeaways()` (with teaspoon/daily-salt context), high-contrast 13–22px typography, auto-filled brand-to-name fallback so Save is enabled, deduplicated OCR status banners, and bespoke motion choreography (`opticalSweep`, `ringReveal`, `cardRise` stagger, `laserGlide`, and `prefers-reduced-motion` support).
