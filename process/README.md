# Swadwise — Project process & handover log

**Current state:** Prototype v0.1.0 (stabilized & unit-tested) · **Last updated:** 10 Dec 2026 · **Status:** buildable, tested via automated unit tests; device camera/OCR field testing still pending (see `STATUS.md`).

This directory is the continuity record for the project. A future developer or coding agent should read this file, then `STATUS.md`, `ARCHITECTURE.md`, `DECISIONS.md`, `ROADMAP.md`, and `MARKET_AND_FEASIBILITY.md` before changing code.

## 1. Problem being solved

Indian packaged-food labels contain useful information, but it is often difficult to locate, read, compare and interpret quickly. Product data may be incomplete, package variants may differ, and consumers have different preferences. Swadwise aims to make packaged-food information understandable without pretending to be a doctor, regulator or definitive safety checker. See `process/MARKET_AND_FEASIBILITY.md` for market sizing, NCD context, FSSAI FoPNL background, and competitor comparisons.

## 2. Prototype objective

Validate the end-to-end user experience and technical feasibility of the first Swadwise workflows:

1. Scan a barcode using the device camera, upload a barcode image, or enter a code manually.
2. Resolve a product from a small local demo catalogue, then try Open Food Facts for an external match, keeping decode, catalogue match, and exact-variant confirmation separate.
3. Capture a food-label image, preprocess it on-device, extract text in the browser with open-source OCR (`Tesseract.js`), and parse candidate ingredients/nutrition into editable fields for user review.
4. View an explainable, clearly labelled prototype food score (withheld as `null` when required fields are missing), ingredient list, nutrition values, allergen declaration and data-confidence notice.
5. Set a personal food lens without changing the universal score.
6. Add identified products to a guided basket and see limited, transparent basket insights.
7. Explore educational alerts and English/Hindi navigation + read-aloud summary.

This is a prototype, not production nutrition software. The demo catalogue is illustrative. OCR text is not verified nutrition data. Open Food Facts is community-contributed and must be attributed. Do not represent this prototype score as an official FSSAI score.

## 3. How the solution is organised

- `src/App.tsx`: user journeys, screens, state, camera/image barcode scanning, OCR review, variant confirmation, basket, and food lens.
- `src/data/products.ts`: small, explicitly demo-labelled seed catalogue.
- `src/lib/api.ts`: frontend barcode lookup client (validates JSON responses from Worker `/api/*`).
- `src/lib/score.ts`: deterministic, transparent heuristic returning `null` if any required nutrition field is missing.
- `src/lib/ocrParser.ts`: canvas image preprocessing (`preprocessLabelImage`) and deterministic label text parser (`parseNutritionLabelText`).
- `worker/index.ts`: Cloudflare Worker API. Routes `/api/health` and `/api/product/:barcode`; forwards other requests to static assets.
- `functions/api/`: Cloudflare Pages Functions compatibility routes mirroring the Worker API.
- `tests/core.test.ts`: unit tests for scoring, OCR label parsing, and Worker API responses.
- `public/`: PWA manifest, icon, reference image, and synthetic test barcode sheet (`/test-barcodes/`).
- `process/`: handover, decision log, architecture, market/feasibility analysis, status and roadmap.
- `docs/`: local run, deploy, test and data-safety notes.

## 4. How a barcode scan communicates across modules

1. `App.tsx` starts `@zxing/browser` camera reader (`BrowserMultiFormatReader` with `EAN_13`, `EAN_8`, `UPC_A`, `UPC_E`, `CODE_128` hints), decodes an uploaded barcode image (`decodeFromImageUrl`), or accepts manual barcode text.
2. A decoded barcode updates decode state and calls `handleLookup(code)`.
3. `src/lib/api.ts` sends `GET /api/product/{code}` to the same-origin Worker API (or via Vite's `/api` dev proxy to `127.0.0.1:8787` when running `wrangler dev`).
4. `worker/index.ts` validates the code (8–14 digits) and checks `src/data/products.ts` first.
5. If not found locally, the Worker requests the Open Food Facts v2 product endpoint.
6. A successful response is normalized to Swadwise's basic `Product` shape (preserving missing fields as `null`, converting `sodium_100g` or `salt_100g` fallback when present) and returned with `match` and `variantConfirmed: false`.
7. If no match exists, the API returns `product: null`; UI asks the user to try again or enter details manually. It does not invent a result.
8. Product detail view renders available data, asks the user to confirm the exact pack/variant on hand, and lets the user add the product to the basket.

## 5. How label OCR works

1. User chooses/captures an image from the Label Photo tab.
2. `preprocessLabelImage()` upscales small images, converts to grayscale, and stretches contrast on an offscreen HTML5 Canvas.
3. `runOcr()` runs open-source `Tesseract.js` (`eng`) in the browser.
4. Extracted text is placed into an editable textarea and parsed by `parseNutritionLabelText()` into editable candidate nutrition values, ingredients, and allergen keyword hints.
5. User is warned that OCR is assistive and can misread curved, small, or low-contrast print; missing values remain `null`.
6. **Future upgrade:** Swap or augment `Tesseract.js` with `@paddleocr/paddleocr-js` (PP-OCRv5/v6 ONNX in WebAssembly) and optional free-tier Cloudflare Workers AI / Gemini API structured extraction for dense multi-column tables.

## 6. Data trust rules

- No result is better than an invented result.
- Barcode identity is not proof that the physical pack/variant matches.
- Product data must retain source, confidence, last-verified date and package version as the project matures.
- Missing values must stay missing; do not turn missing values into zero or favourable claims.
- A product's universal score must remain separate from user-specific flags.
- The prototype scoring heuristic is not clinically validated, category-normalized or FSSAI-approved.
- Allergen declarations are not safety guarantees. Never claim that a product is safe for a person with an allergy.
- Never use an LLM to invent ingredients or nutrition values.

## 7. Continue from here

Follow the sequence in `STATUS.md` and `ROADMAP.md`. Run `npm run cf:dev` to test the full Worker + SPA locally, test camera permissions and external Open Food Facts lookup on a physical phone, record results in `STATUS.md`, and then move to Phase 2 (Cloudflare D1 database + PaddleOCR WASM upgrade).
