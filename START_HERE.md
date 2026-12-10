# Start here — Windows quick start

1. Extract `Swadwise_Prototype_v0.1.zip` to a normal folder, for example `C:\Projects\Swadwise`.
2. Install Node.js 22 LTS (or Node.js 20+).
3. Open the extracted folder in VS Code.
4. In VS Code, open **Terminal → New Terminal** (PowerShell is fine).
5. Run:

```powershell
npm install
npm run dev
```

6. Open the localhost URL printed in the terminal (usually `http://localhost:5173`).
7. Open the scanner screen and use the sample barcode sheet at `http://localhost:5173/test-barcodes/` on another screen. Allow camera permission.

For the full Cloudflare Worker API locally:

```powershell
npm run cf:dev
```

For deployment:

```powershell
npx wrangler login
npm run deploy
```

Read `docs/LOCAL_SETUP.md`, `docs/TESTING.md` and `docs/CLOUDFLARE_DEPLOY.md` for details. If a command fails, copy the complete terminal error into ChatGPT or your coding agent together with the `process/` folder.
