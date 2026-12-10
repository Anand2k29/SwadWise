# Manual prototype test plan

Record date, device/browser, result and bug for every test. Do not mark a feature verified until you have performed the test.

| Test | Steps | Expected result | Status |
|---|---|---|---|
| App start | `npm install`; `npm run dev` | Home screen renders without console errors | Not run in handover |
| Barcode camera | Tap Scan → Open camera → allow permission → point at EAN-13 barcode | Barcode decodes and lookup begins | Requires device test |
| Manual barcode | Enter `8901058001235` | Classic Oats product detail opens | Pending runtime build |
| Unknown barcode | Enter a valid unlisted code | OFF lookup attempted; no-match message if unavailable | Requires internet test |
| Invalid barcode | Enter letters/too-short code | API rejects invalid code with clear message | Pending runtime build |
| Label OCR | Upload clear ingredient photo | OCR text appears editable; warning remains visible | Requires OCR runtime test |
| Basket | Add product from detail; open basket | Product appears once; can remove it | Pending runtime build |
| Food lens | Toggle preferences; save; inspect product | Personal flag is separate from universal score | Pending runtime build |
| Language | Toggle EN / हिन्दी | Primary nav and key labels change | Pending runtime build |
| Responsive | Test 360px phone and desktop width | Mobile bottom nav; desktop sidebar; no horizontal overflow | Requires browser test |
| Cloudflare | `npm run build`; `npx wrangler deploy` | Worker serves SPA and `/api/health` returns ok | Requires account deployment |

## Barcode acceptance criteria for MVP
- Test at least 30 physical products across EAN-13/EAN-8/UPC-A and varied print quality.
- Measure decode success separately from product catalogue match success.
- Never count a barcode decoded as a product identified.
- Every ambiguous or missing match must provide manual fallback.
- Confirm product name, flavour, pack size and package version with user when needed.

## Physical camera scan test using included barcodes
After starting `npm run dev`, open `http://localhost:5173/test-barcodes/` on a laptop/second device. On the phone running Swadwise, open Scan → Barcode scan → Open camera and point at one of the displayed EAN-13 symbols. These are synthetic test identifiers with valid EAN-13 check digits and map to local demo products; they are not real retail GTINs. If testing on a single phone, print the SVG files from `public/test-barcodes/` and scan the printout.
