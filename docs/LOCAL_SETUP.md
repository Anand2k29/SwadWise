# Run Swadwise locally

## Requirements
- Node.js 20+ (Node 22 recommended)
- npm 10+
- Chrome/Edge/Firefox/Safari modern version

## Install and run
```bash
npm install
npm run dev
```
Open the local URL printed by Vite (normally `http://localhost:5173`). Camera access is allowed on localhost by modern browsers. Allow camera permission when prompted. In this fast Vite mode, the UI uses its local demo fallback if the Worker API is not running.

## Test the demo scanner
Use one of these sample barcodes in the scanner screen:
- `8901058001235` — Classic Oats
- `8901725180126` — Masala Potato Chips
- `8901262150057` — Mango Fruit Drink
- `8901491101011` — Roasted Chana
- `8906001234562` — Wheat Digestive Biscuits

For a real barcode not in the demo catalogue, the Worker calls Open Food Facts. Internet access is required. The response may be incomplete or absent.

## Production build / local preview
```bash
npm run build
npm run preview
```

## Notes
- Camera scanning requires HTTPS in deployed environments (localhost is treated as secure).
- OCR is executed in the browser; first run downloads OCR language assets and can take time.
- App state is currently in memory. Refreshing the browser resets basket and food lens selections.

## Full local Worker + assets mode
```bash
npm run cf:dev
```
This builds the frontend and starts Wrangler locally so both `/api/*` routes and static assets run through the same Worker, closer to production. Open the local URL Wrangler prints (normally `http://localhost:8787`).
