# Architecture & product decisions

| Decision | Current choice | Reason / revisit when |
|---|---|---|
| Product name | Swadwise | Chosen brand direction |
| App form | Mobile-first PWA | Shareable URL, installable, single web codebase |
| UI | React + TypeScript + Vite | Familiar ecosystem, quick prototype iteration |
| Primary hosting | Cloudflare Workers + Static Assets | One app deployment for SPA and API (`run_worker_first: ["/api/*"]`) |
| Legacy/alternative hosting | Cloudflare Pages + Functions | Included under `functions/api/` as a secondary option |
| Barcode | `@zxing/browser` (camera + image upload) + manual fallback | Camera-first with `TRY_HARDER` + retail 1D format hints; image upload lets users test without a webcam |
| Product lookup | Local demo fixtures, then Open Food Facts v2 (no API key) | Predictable demo plus free open external catalogue lookup; missing values remain `null` |
| Match verification | Explicit 3-stage state: Decode -> Match -> Variant Confirmation | Prevents treating barcode decode as proof of exact pack/flavour/formulation |
| Label OCR (v0.1) | Official `@paddleocr/paddleocr-js` (PP-OCRv5 ONNX/WASM) + spatial row reconstruction + `Tesseract.js` fallback + optional Cloudflare Workers AI (`/api/ocr/extract`) | Best-in-class open-source browser OCR with zero external API keys; Workers AI uses native `AI` binding (10k Neurons/day free) with strict `null` for unclear fields |
| Label OCR (Phase 2 upgrade) | Fine-tuned Indian nutrition-panel detector (YOLO/Roboflow) + `PaddleOCR` / `Robotoff` admin queue | Needed only after collecting real Indian curved-pouch label datasets |
| Score | Transparent deterministic heuristic for demo only | Returns `null` when any of the 6 fields is missing; never imply official FSSAI or medical validity |
| Data store | `localStorage` in v0.1; D1 + R2 in Phase 2 | Local-only persistence for prototype; wire `process/database-schema.sql` before multi-user beta |
| Basket | Only explicitly added products + dynamic basket summary | No guessing hidden/uncaptured basket items; flags unconfirmed packs |
| Personalization | Separate flags from universal score | Preserve score comparability and avoid personalized score manipulation |
| Languages | English + partial Hindi UI + `en-IN`/`hi-IN` speech read-aloud | Complete translations and Hindi ingredient glossary remain roadmap items |
| Automated testing | Node test runner + `esbuild` (`tests/core.test.ts`) | Fast zero-framework unit tests for scoring, OCR parsing, and Worker API routes |

## Free API & zero-key boundaries
- **No paid or private API keys are required** for Prototype v0.1.
- Open Food Facts v2/v3 is free without an API key; Cloudflare Workers Free Tier requires only account login (`wrangler login`).
- Any future AI-assisted label structuring (Cloudflare Workers AI 10k Neurons/day free tier or Google Gemini AI Studio free tier) must run behind the Worker, remain strictly optional, return `null` for unreadable values, and never invent nutrition/ingredient facts.

## Rejected shortcuts
- Do not infer nutrition from front-of-pack artwork or a product photo alone.
- Do not assume barcode match means the exact variant/pack is correct.
- Do not use an LLM as the source of nutrition facts.
- Do not market prototype score as FSSAI-approved.
