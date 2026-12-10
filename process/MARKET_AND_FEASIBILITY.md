# Market Validation, Feasibility, OCR & Free-Stack Analysis

**Last updated:** 10 Dec 2026 · **Scope:** Prototype v0.1.0 research & strategic assessment

---

## 1. Is the problem real in India?

Yes — the problem is well documented across market, public health, and regulatory evidence:

- **Packaged food & UPF growth:** India's packaged food market is estimated around \$147–150B+, and retail Ultra-Processed Food (UPF) sales have grown rapidly (cited around ~13.37% CAGR over the past decade in ICRIER / BMC Public Health analyses).
- **Metabolic & NCD burden:** Non-Communicable Diseases (NCDs) account for roughly 63%–71% of deaths in India. ICMR-INDIAB data reports ~11.4% diabetes prevalence (~101M+ adults), ~15.3% prediabetes, ~28.6% generalized obesity, ~39.5% abdominal obesity, and ~35.5%+ hypertension.
- **Label comprehension gap & regulatory turning point:** Back-of-pack nutrition tables use small fonts, per-100g vs per-serving ambiguity, and technical ingredient names (`INS` codes, hidden sugars/sodium). Following protracted debate between Health Star Ratings and warning labels, India's Supreme Court (*3S and Our Health Society v. Union of India*) directed FSSAI toward mandatory **Front-of-Pack Nutrition Labelling (FoPNL)** with red hexagonal warning symbols for high sugar, saturated fat, and sodium.
- **Why consumers still struggle:** Even with FoPNL warnings, consumers face missing online nutrition details, regional brands absent from Western apps, formulation differences across pack sizes/variants, and misleading front-of-pack marketing claims ("No added sugar" vs fruit concentrates, "Whole wheat" vs refined flour majority).

---

## 2. Why Swadwise & How Our Solution Helps

| Consumer pain point | How Swadwise helps | Guardrail / honesty boundary |
|---|---|---|
| Western apps fail on Indian shelves | Local catalogue + Open Food Facts lookup + manual/OCR fallback | Never invents missing nutrition; keeps fields `null` |
| Barcodes match wrong pack/variant | Separates **Decode -> Catalogue Match -> Exact-Variant Confirmation** | Prompts user to confirm flavour, size, and label on hand |
| One-size-fits-all scores mislead | Universal heuristic stays separate from **Personal Food Lens** | Explicitly not FSSAI-approved or medical advice |
| Shoppers buy by basket, not single SKU | **Smart Basket** highlights sugar/sodium & fibre across confirmed items | Only evaluates explicitly added items |
| English-only fine print excludes families | English + partial Hindi UI + `en-IN`/`hi-IN` read-aloud summary | Full Hindi ingredient glossary planned for Phase 3 |

---

## 3. Target Audience, Expected Users & Expected Impact

### Primary User Segments
1. **Health-conscious urban & semi-urban families (25–45 yrs):** Parents checking snacks, biscuits, breakfast cereals, and beverages for children.
2. **Chronic-condition & dietary-lens shoppers:** Households managing diabetes (added sugars), hypertension (sodium), or saturated fat who need quick filtering without reading tiny tables.
3. **Bilingual Tier-2/Tier-3 consumers:** Shoppers more comfortable with Hindi navigation and audio read-aloud summaries.
4. **Community contributors & nutrition-literacy advocates:** Users willing to photograph missing Indian labels to improve open product transparency.

### Expected Impact (when Phase 2–3 data coverage is reached)
- **Faster shelf & pantry comprehension:** Under 10 seconds to inspect sugar/sodium/saturated-fat/ingredient flags without manual math.
- **Reduced "health-halo" confusion:** Exposes high-sugar drinks or high-sodium snacks hidden behind front-of-pack claims.
- **Open Indian food transparency:** Structured, human-verified packaging versions + optional write-back to Open Food Facts helps close the regional Indian SKU data gap.

---

## 4. Competitor Comparison

| App / Platform | Strengths | Gaps / Limitations in India | How Swadwise differentiates |
|---|---|---|---|
| **TruthIn** | Strong Indian shelf coverage, personalized health/allergy alerts, ICMR-NIN recognition | Proprietary closed database & scoring logic; native app lock-in | Open-first architecture, PWA URL (zero install), transparent confidence/provenance |
| **AaharIQ / FactsScan** | Localized for Indian barcodes & quick grades | Closed data pipelines; limited basket-level & offline OCR tooling | Separates universal score from personal lens + basket intelligence + EN/HI voice |
| **LabelSaaf** | Photo/OCR-driven ingredient & nutrition breakdown | Focused on single-label scan rather than ongoing basket & variant versioning | Combines barcode + preprocessed OCR + variant confirmation + basket snapshot |
| **Yuka** | Huge EU/US adoption, clean UX | Weak Indian regional SKU coverage; EU/US thresholds don't match FSSAI context | Built for Indian packaged foods, FSSAI-aware terminology, and EN/HI accessibility |
| **Open Food Facts** | Free, open-source (ODbL), 10k+ Indian SKUs, Robotoff OCR | Crowdsourced completeness varies; UX is contributor-oriented | Consumer-friendly PWA layer on top of OFF + curated D1 verification |
| **FSSAI Food Safety Connect** | Official licence verification & grievance filing | Not a nutrition/ingredient interpreter | Complementary: Swadwise can deep-link or verify FSSAI licence numbers later |

---

## 5. Feasibility Matrix

| Dimension | Assessment | Notes & Risks |
|---|---|---|
| **Buildability** | **High** | React + TS + Vite + Cloudflare Workers Static Assets is lean, standard, and already compiles cleanly (`npm run build` + `npm test`). |
| **Scalability** | **High (infra) / Medium (data)** | Cloudflare edge + D1 + R2 scales cheaply at zero/low ops cost. The true scaling bottleneck is **verified Indian SKU data curation**, not servers. |
| **Innovation** | **Medium–High** | Combining barcode + on-device preprocessed OCR + separate variant confirmation + basket intelligence + bilingual voice in one lightweight PWA. |
| **Uniqueness** | **Medium–High** | Radical data honesty ("no result is better than an invented result", `null` stays `null`, decode ≠ match ≠ confirmed) + open provenance/versioning. |
| **Practical Feasibility** | **Moderate (needs Phase 1–2 execution)** | Must solve 3 real-world hurdles: (1) Indian barcode coverage gaps, (2) label OCR accuracy on curved glossy pouches, (3) DPDP & liability disclaimers. |

---

## 6. Open-Source OCR & Free-Tier API Analysis

### A. Open-Source OCR Landscape (for Food Labels)
1. **Current Prototype (`Tesseract.js` v6 — Apache-2.0):**
   - Runs 100% client-side in the browser (zero server cost, zero API keys, full privacy).
   - **Upgrade added in v0.1.1:** Added HTML5 Canvas preprocessing (`preprocessLabelImage` in `src/lib/ocrParser.ts` — upscaling, grayscale, linear contrast stretching) and deterministic regex parsing (`parseNutritionLabelText`) into editable nutrition/ingredient/allergen fields.
   - **Limitation:** Traditional Tesseract still struggles on curved pouches, glossy reflections, and multi-column nutrition tables.
2. **Recommended Phase 2 Browser Upgrade (`@paddleocr/paddleocr-js` / PP-OCRv5–v6 ONNX via WebAssembly):**
   - Official open-source browser SDK for **PaddleOCR** using ONNX Runtime Web (WASM/WebGL).
   - Much stronger text-box detection on dense nutrition grids and slanted/angled packaging while remaining 100% client-side and deterministic (no LLM number hallucinations).
3. **Other Open-Source Server/Research Engines:**
   - **Open Food Facts Robotoff** (`github.com/openfoodfacts/robotoff`): Python microservice purpose-built for food ingredient & nutrition table extraction.
   - **Surya / PaddleOCR-VL / DeepSeek-OCR:** Strong open-weight document/table VLMs for backend admin verification queues (Phase 2/3 when GPU/worker queues exist).

### B. Free APIs & Zero-Cost Tier Stack (What API Keys Are Needed?)

| Service | Cost / Free Tier | API Key Required? | Role in Swadwise |
|---|---|---|---|
| **Open Food Facts API (v2/v3)** | 100% Free (ODbL open data) | **No API key needed** (just a polite `User-Agent`) | Live barcode fallback for 10,000+ Indian & global products |
| **Cloudflare Workers + Static Assets + D1 + R2** | Free plan (100k Worker req/day, D1/R2 free allowances) | **No API key** (free Cloudflare login via `npx wrangler login`) | Edge hosting, `/api/*` endpoints, future product/version DB |
| **Cloudflare Workers AI** *(optional)* | **10,000 Neurons/day free** (no credit card required) | Uses Cloudflare `AI` binding (no external key) | Optional vision structuring (`@cf/meta/llama-3.2-11b-vision-instruct`) |
| **Google Gemini API (AI Studio)** *(optional)* | Free tier (rate-limited RPM/RPD) | Free key from Google AI Studio (`GEMINI_API_KEY` secret on Worker) | Optional structured JSON parsing of user-reviewed label photos |
| **USDA FoodData Central** *(optional)* | 100% Free `.gov` API | Free `.gov` API key | Whole/raw unbranded commodities only (poor for Indian packaged SKUs) |
| **OCR.space** *(optional)* | 25,000 req/month free (500/day, 1 MB max) | Free key | Optional fallback OCR if client-side OCR fails (still needs regex parsing) |

**Bottom line for Prototype v0.1:** **Zero paid or private API keys are required** to run and test Swadwise locally or deploy to Cloudflare Workers Free Tier.

---

## 7. Future Integrations Roadmap
- **Cloudflare D1 + R2 (`process/database-schema.sql`):** Versioned Indian product catalog, packaging photos, and human verification queue.
- **Open Food Facts Write-Back:** Contribute user-verified Indian products/photos back to Open Food Facts (ODbL compliant).
- **FSSAI FoPNL Alignment:** Map nutrition facts to official FSSAI red-hexagon warning thresholds once finalized/notified, plus optional FSSAI licence number lookup.
- **Quick-Commerce & Grocery Workflows:** Shareable basket reports and browser-extension/deep-link checks for Blinkit, Zepto, BigBasket, or ONDC product pages.
- **Multilingual Voice & Glossary:** Full Hindi + regional language ingredient dictionary (`INS` additive decoder) with accessible voice read-out.

## 8. Recommended Kaggle & Roboflow Datasets (for Phase 1–2 Expansion)

If sourcing external datasets from Kaggle or Roboflow to expand Indian SKU coverage and OCR accuracy:

1. **Kaggle — Tabular Indian Packaged Food & Ingredient Variant Datasets (Highest Value for D1 Seeding)**
   - *Indian Packaged Foods Nutritional Composition* datasets (product name, brand, category, ingredients text, serving size, nutrition per 100 g).
   - *Indian Food Ingredients & Label Variants* datasets (mapping raw label phrasing like `"Palmolein oil"`, `"Refined Wheat Flour (Maida)"`, `"INS 322"` to canonical ingredient names and allergen tags).
   - *Data-trust note:* Keep source provenance and mark bulk-imported records as `partial` / `unverified` until spot-checked against current packs.

2. **Roboflow Universe — Packaged Food Label Panel & Barcode Detection (Highest Value for Camera/OCR Cropping)**
   - **Nutrition Table & Ingredients Panel Detection (YOLO bounding-box datasets):** Searches for `"nutrition label"`, `"food label"`, or `"barcode detection"` on Roboflow Universe. Cropping specifically to the `nutrition_table` and `ingredient_list` bounding boxes before passing to PaddleOCR cuts background clutter and curved-wrap noise dramatically.
   - **Custom Indian Shelf Dataset (if bootstrapping on Roboflow):** 100–300 smartphone photos of common Indian snacks, biscuits, noodles, dairy, and drinks annotated with 3 classes (`barcode`, `ingredients_panel`, `nutrition_table`) is enough to fine-tune a lightweight YOLOv8n/YOLO11n cropper.
