# Architecture

## Current architecture

```text
Mobile / Desktop Browser
  ├─ React UI (src/App.tsx)
  │   ├─ ZXing camera barcode reader
  │   ├─ Tesseract.js browser OCR
  │   ├─ Product detail + score presentation
  │   ├─ Basket + personal lens state
  │   └─ Same-origin fetch client (src/lib/api.ts)
  │
  └─ Cloudflare Worker (worker/index.ts)
      ├─ GET /api/health
      ├─ GET /api/product/:barcode
      │    ├─ local demo catalogue
      │    └─ Open Food Facts API fallback
      └─ ASSETS binding → Vite build output (dist)
```

## Technology choices
- React + TypeScript: fast UI iteration, typed modules and broad agent familiarity.
- Vite: local development/build tool.
- Cloudflare Workers Static Assets: one deployment for frontend and same-origin API; recommended for a new full-stack Cloudflare project.
- ZXing browser: camera barcode decoding.
- Tesseract.js: browser-side OCR experiment; avoids sending a label photo to a server in this prototype.
- Open Food Facts: external community product-data lookup, not a guaranteed source of complete/verified Indian products.

## Future production architecture
- Cloudflare Worker API with explicit route modules and Zod validation.
- Cloudflare D1 for relational product, version, source and verification records at MVP scale; R2 for user-submitted package photos with retention controls.
- Queues for OCR/verification jobs if asynchronous processing becomes necessary.
- Human verification/admin console before claiming data as verified.
- Durable user preferences and baskets with authenticated sessions and consent.
- Optional Postgres/Hyperdrive later if data modelling, analytics or integrations outgrow D1.

## Data boundaries
Product facts, user preferences, scan evidence, and derived score results must be stored separately. Version product formulations rather than overwriting them. Record score methodology version and provenance for every published score.
