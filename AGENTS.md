# Instructions for future coding agents

Before editing, read these files in order:
1. `process/README.md` — product problem and end-to-end workflow.
2. `process/STATUS.md` — what is implemented and what is not.
3. `process/ARCHITECTURE.md` — modules and communication flow.
4. `process/DECISIONS.md` — decisions already made and why.
5. `process/ROADMAP.md` — recommended next work.
6. `docs/TESTING.md` — manual acceptance checks.

Rules:
- Do not silently replace Cloudflare Workers Static Assets with another host architecture.
- Keep `/api/*` routes on the Worker and ensure `assets.run_worker_first` continues to include `/api/*`.
- Do not claim barcode scanning works until tested on a physical phone and browser webcam. Record device, barcode format and result in `process/STATUS.md`.
- Do not mark a decoded barcode as a successful product match. Track decode, catalogue match and exact-variant confirmation separately.
- Do not invent nutrition or ingredient values when a product is missing.
- Do not present the prototype heuristic as FSSAI-approved or medically validated.
- Do not guarantee allergen safety.
- Keep source provenance and product versioning when implementing the database.
- Update `process/STATUS.md`, `process/WORK_LOG.md`, and `process/ROADMAP.md` after meaningful work so another agent can continue without reconstructing context.
