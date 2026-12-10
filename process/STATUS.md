# Current status — 0.1.0

**Last updated:** 10 Dec 2026

## Implemented and verified in code/build
- React + TypeScript + Vite mobile-first PWA shell (`npm run build` passes with zero TypeScript or Vite errors as of 10 Dec 2026).
- Automated unit test suite (`npm test` via `tests/core.test.ts` — 4/4 tests passing as of 10 Dec 2026) covering `calculateScore`, `scoreLabel`, `parseNutritionLabelText`, and `worker/index.ts` routes (`/api/health`, invalid barcode `400`, demo barcode lookup).
- Responsive desktop sidebar and mobile bottom navigation across 6 screens (`home`, `scan`, `basket`, `insights`, `alerts`, `profile`).
- Live barcode camera scanning via `@zxing/browser` (with `TRY_HARDER` + `EAN_13`, `EAN_8`, `UPC_A`, `UPC_E`, `CODE_128` hints and clean stream release), **plus** barcode-from-image upload (`decodeFromImageUrl`) and manual barcode entry.
- Separate tracking of barcode decode, catalogue match (`prototype-catalogue`, `open-food-facts`, `user-entered`), and explicit user **exact pack & variant confirmation** inside Product Detail and Smart Basket.
- Cloudflare Worker API route (`/api/health`, `/api/product/:barcode`) with validation, local demo catalogue check, and Open Food Facts v2 fallback (preserving missing values as `null`, with `salt_100g` -> `sodium` conversion fallback when `sodium_100g` is absent).
- Vite dev proxy (`/api` -> `http://127.0.0.1:8787`) in `vite.config.ts` so `vite` and `wrangler dev` work cleanly together.
- Label photo upload/camera capture with on-device Canvas preprocessing (`preprocessLabelImage`), open-source `Tesseract.js` OCR, and deterministic structured label parsing (`parseNutritionLabelText`) into editable candidate nutrition/ingredient/allergen fields.
- Product detail sheet with overview, ingredients, nutrition tabs, `null`-safe score display, and browser speech synthesis read-aloud (`en-IN` / `hi-IN`).
- Dynamic basket snapshot insights reflecting actual items in the basket, unconfirmed pack count, and incomplete-nutrition items.
- Local browser persistence (`localStorage`) for basket, Food Lens preferences, and EN/HI language.
- PWA manifest, custom icon, reference image, Cloudflare Worker static asset config (`wrangler.jsonc`), Pages Functions compatibility routes (`functions/api/`), and 5 synthetic EAN-13 test barcode SVGs at `/test-barcodes/`.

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
| 2026-12-10 | Windows dev environment (automated) | `npm run build` & `npm test` (4 unit tests) | Passed cleanly; no physical camera or live OFF network test run in sandbox. |
