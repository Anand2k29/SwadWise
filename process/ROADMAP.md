# Roadmap from prototype to MVP

## Phase 0 — Prototype (current)
- [x] UI shell and key MVP journeys
- [x] Barcode camera, image-upload, and manual lookup prototype
- [x] Open Food Facts lookup fallback (no API key required)
- [x] Label image preprocessing + open-source `Tesseract.js` OCR + deterministic nutrition/ingredient parser
- [x] Product report, `null`-safe demo score, variant confirmation, personal lens, and dynamic basket prototype
- [x] Cloudflare Worker configuration, unit tests (`npm test`), and handover/market docs
- [ ] Verify on actual Android devices & desktop webcam and record test results in `STATUS.md`

## Phase 1 — Stabilise & field-test the prototype
1. Run `npm run cf:dev` and test live Open Food Facts barcode lookup + `/test-barcodes/` camera scanning on physical Android & webcam hardware.
2. Test barcode decode for EAN-13, EAN-8, and UPC-A across low-light, curved pouches, and damaged labels; log decode vs match rates separately.
3. Test Label OCR on 20+ real Indian packaged-food photos (snacks, biscuits, dairy, noodles, drinks); collect misreads.
4. Evaluate replacing/augmenting `Tesseract.js` with **`@paddleocr/paddleocr-js`** (open-source PP-OCRv5/v6 ONNX in WebAssembly) for denser multi-column nutrition tables.
5. Add optional Worker endpoint (`/api/ocr/parse`) backed by free-tier Cloudflare Workers AI or Gemini AI Studio (strictly gated, returning `null` for unreadable values, user-confirmed).

## Phase 2 — Trusted data foundation
1. Wire Cloudflare D1 (`process/database-schema.sql`) for product, product version, identifier, ingredients, nutrition, sources, verification, and score methodology.
2. Wire Cloudflare R2 for user-submitted packaging evidence photos with retention & DPDP consent controls.
3. Add admin review interface and correction workflow; support Open Food Facts ODbL attribution and optional write-back.
4. Add FSSAI FoPNL threshold alignment (sugar, saturated fat, sodium warning indicators) and category-aware, expert-reviewed scoring methodology with versioned unit tests.

## Phase 3 — Complete MVP workflows
1. Guided multi-photo product capture (front pack, barcode, ingredients, nutrition table) with structured extraction.
2. Confidence breakdown: barcode identity, variant confirmation, OCR certainty, nutrition completeness, and data freshness.
3. Explainable ingredient & `INS` additive dictionary in English and Hindi.
4. Full English/Hindi UI and enhanced voice read-out.
5. Product comparison and transparent lower-sugar / lower-sodium / higher-fibre swaps within the same category.

## Phase 4 — Private beta & release
- Nutritionist/food scientist review of scoring & thresholds.
- Security/privacy review, DPDP compliance assessment, consent and data deletion flows.
- Accessibility and low-end Android performance testing (including WASM OCR bundle/memory budgets).
- Closed beta tracking scan correctness, OCR field accuracy, repeat use, and user correction rate.
- Launch only when Indian SKU coverage and quality gates are met.
