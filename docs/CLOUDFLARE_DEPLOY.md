# Deploy to Cloudflare (Workers & Pages Guide)

## 1. Before Pushing to GitHub (Safety Check)
Verify that `.env`, `.dev.vars`, `node_modules/`, `dist/`, and large dataset files under `dataset/` are **not** tracked by Git:
```powershell
git status
```
`.gitignore` already ignores `.env`, `.env.*` (except `.env.example`), `.dev.vars`, `node_modules/`, `dist/`, `.wrangler/`, and `dataset/*` (except `dataset/README.md`).
- **Never** put private keys in `VITE_*` variables (they are bundled into public browser JS).
- Store local secrets in `.env` (for CLI) or `.dev.vars` (for `wrangler dev`).

---

## 2. Option A: Cloudflare Workers + Static Assets (Recommended)
`wrangler.jsonc` configures one unified deployment for the React SPA (`./dist`), `/api/*` endpoints (`worker/index.ts`), and the Workers AI binding (`env.AI`).

### Via Cloudflare Dashboard (GitHub Auto-Deploy — No Local OAuth Needed)
1. Push your repository to GitHub.
2. Open **Cloudflare Dashboard → Compute (Workers) → Workers & Pages → Create → Import a repository**.
3. Select your GitHub repo.
4. Set:
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy`
5. Click **Save and Deploy**. Cloudflare reads `wrangler.jsonc` automatically, binds `ASSETS` and `AI`, and gives you a live `https://swadwise-prototype.<your-subdomain>.workers.dev` URL.

### Via Local CLI using `.env` API Token
1. In Cloudflare Dashboard → **My Profile → API Tokens → Create Token**, use the **Edit Cloudflare Workers** template.
2. Put your token in `.env` (`CLOUDFLARE_API_TOKEN=...`), then in PowerShell:
   ```powershell
   Get-Content .env | ForEach-Object {
     if ($_ -match '^([^#=]+)=(.*)$') { [Environment]::SetEnvironmentVariable($matches[1].Trim(), $matches[2].Trim()) }
   }
   npm run deploy
   ```
3. Verify `https://YOUR-WORKER-DOMAIN/api/health` returns `{ "ok": true, "workersAiBound": true }`.

---

## 3. Option B: Cloudflare Pages + Pages Functions (Alternative)
Compatible Pages Functions live under `functions/api/`:
- `functions/api/health.ts`
- `functions/api/product/[barcode].ts`
- `functions/api/ocr/extract.ts`

To deploy via **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**:
1. Select your GitHub repository.
2. Set:
   - **Framework preset:** `Vite` (or `None`)
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. *(Optional for Workers AI OCR)* After creating the Pages project, go to **Settings → Bindings → Add → Workers AI** and name the variable `AI`.
4. Trigger a deploy and check `https://YOUR-PAGES-DOMAIN/api/health`.

---

## 4. Future Phase 2 D1 Setup (Not Wired Yet)
```powershell
npx wrangler d1 create swadwise-db
```
Add the returned `database_id` to `d1_databases` in `wrangler.jsonc` and apply `process/database-schema.sql`.
