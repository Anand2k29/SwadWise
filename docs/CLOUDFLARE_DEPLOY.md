# Deploy to Cloudflare Workers (recommended)

The project uses the Cloudflare Vite plugin and a Worker entrypoint with Static Assets. This is the recommended path for a new React + API app on Cloudflare. It deploys the SPA and `/api/*` endpoints together.

## 1. Create/login to Cloudflare
```bash
npx wrangler login
```

## 2. Install and test
```bash
npm install
npm run dev
```

## 3. Build and deploy
```bash
npm run build
npx wrangler deploy
```
The Worker is configured in `wrangler.jsonc`. The deployed app URL appears in Wrangler output. Add a custom domain from Cloudflare Dashboard → Workers & Pages → your Worker → Settings/Domains & Routes.

## 4. Check API health
Open `https://YOUR-WORKER-DOMAIN/api/health`. Expected JSON includes `ok: true`.

## 5. Future D1 setup (not required for this prototype)
```bash
npx wrangler d1 create swadwise-db
```
Copy the returned database ID into a `d1_databases` binding in `wrangler.jsonc`, add `binding: "DB"`, and create migrations under `migrations/`. Do not paste database credentials into source code. D1 is not currently wired into this prototype.

## Cloudflare Pages alternative
If you prefer Pages for a static-only prototype:
1. Build with `npm run build`.
2. Create a Pages project from your Git repository.
3. Build command: `npm run build`; output directory: `dist`.
4. For API functionality, add Pages Functions under `/functions/api/*` and port the logic from `worker/index.ts`. The included Worker API does not automatically run as Pages Functions.

Cloudflare's current docs direct new full-stack React projects to Workers + Static Assets rather than Pages Functions. Pages remains an option for existing/static projects.

## Vercel alternative
The frontend is a standard Vite app and can be deployed to Vercel with `npm run build` and output directory `dist`. The Cloudflare Worker API will not run on Vercel unchanged; port API routes to Vercel Functions or keep the API on Cloudflare and configure a same-origin/proxy strategy. Keep secrets in platform environment variables.

A Pages-compatible API implementation is included under `functions/api/`. When using Pages, Cloudflare detects these Functions automatically. They mirror the Worker routes for `/api/health` and `/api/product/:barcode`; the primary recommended deployment remains the Worker configured by `wrangler.jsonc`.
