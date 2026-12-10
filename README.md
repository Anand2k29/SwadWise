# Swadwise — Working Prototype

A mobile-first food-label intelligence PWA prototype built with React, TypeScript, Vite and Cloudflare Workers Static Assets.

## Quick start
See [`START_HERE.md`](START_HERE.md) for Windows setup instructions.
```bash
npm install
npm run dev
```
Open the localhost URL Vite prints. For a full guide, see [`docs/LOCAL_SETUP.md`](docs/LOCAL_SETUP.md).

## Deploy
```bash
npx wrangler login
npm run build
npx wrangler deploy
```
See [`docs/CLOUDFLARE_DEPLOY.md`](docs/CLOUDFLARE_DEPLOY.md).

## Read this before extending
Start with [`process/README.md`](process/README.md), then `process/STATUS.md`, `process/ARCHITECTURE.md`, `process/DECISIONS.md` and `process/ROADMAP.md`. This is the handover record for future coding agents.

## Prototype capabilities
- Barcode camera scan (ZXing) and manual barcode lookup.
- Local demo catalogue and Open Food Facts lookup fallback through the Worker.
- Label photo capture and browser OCR (Tesseract.js); user-review required.
- Product report, ingredients/nutrition tabs and clearly labelled prototype score.
- Smart basket, personal food lens, alerts and partial English/Hindi UI.
- Responsive PWA layout and Cloudflare Worker API.

## Important limitations
This is not a production-ready food safety or medical product. Demo nutrition records are illustrative. OCR is not structured/verified. Basket and preference state are not persisted. Allergen information is not a safety guarantee. The prototype score is not an official FSSAI rating. See `docs/DATA_SAFETY.md` and `process/STATUS.md`.
