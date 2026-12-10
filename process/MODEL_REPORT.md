# Swadwise Trained Models & Dataset Benchmark Report

Generated directly by `scripts/train_swadwise_models.py` from the Kaggle datasets in `dataset/`.

## 1. Datasets Used
- **Indian Packaged Foods (`packaged_foods_india.csv`):** 852 SKUs normalized to per-100g (`src/data/indianCatalog.json`, 521,402 bytes).
- **Indian Food 101 (`indian_food.csv`):** 255 traditional dishes mined for culinary ingredient vocabulary.
- **OCR Barcodes Detection (`annotations.xml`):** 11 annotated high-resolution images benchmarked with OpenCV `BarcodeDetector`.

## 2. Trained Model 1 — Indian Grocery Category Classifier
- **Architecture:** TF-IDF (unigrams + bigrams, 1,200 features, sublinear TF) + balanced Logistic Regression exported to `src/data/trainedModel.json` (`228,794` bytes total) for real-time browser/Worker inference.
- **Classes:** 9 Indian grocery categories.
- **80/20 Stratified Holdout Accuracy:** 91.23% (Macro-F1: 0.857).
- **5-Fold Stratified Cross-Validation Accuracy:** 91.79% ± 0.97%.

## 3. Trained Model 2 — Ingredient-Pattern HFSS Risk Signal Estimators
*(Used only as an advisory warning on OCR/unverified ingredient lists — never invents nutrition numbers or replaces pack verification.)*

| Signal (per 100g threshold) | Samples | Positive Rate | Holdout Accuracy | Precision | Recall | F1 |
|---|---:|---:|---:|---:|---:|---:|
| `highSugar` | 836 | 61.0% | 85.71% | 0.890 | 0.873 | 0.881 |
| `highSatFat` | 836 | 54.1% | 86.90% | 0.863 | 0.901 | 0.882 |
| `highSodium` | 836 | 25.0% | 85.12% | 0.673 | 0.786 | 0.725 |

## 4. Barcode Decoder Benchmark (`dataset/ocr-barcodes-detection`)
- **Full uncropped 3024×4032 frame decode rate:** 9 / 11
- **Padded ROI crop + CLAHE contrast + 90° rotation decode rate:** 0 / 11

| Image | Expected Code | Full Frame | ROI + CLAHE Contrast |
|---|---|---|---|
| `images/0.png` | `4603785f175695` | MISS | MISS |
| `images/1.png` | `2274336000012` | PASS | MISS |
| `images/2.png` | `8015565030906` | PASS | MISS |
| `images/3.png` | `4607114690682` | PASS | MISS |
| `images/4.png` | `4680150844585` | PASS | MISS |
| `images/5.png` | `4612727197114` | PASS | MISS |
| `images/6.png` | `4902179021618` | PASS | MISS |
| `images/7.png` | `2126168008424` | PASS | MISS |
| `images/8.png` | `4810268021985` | PASS | MISS |
| `images/9.png` | `4607037122734` | MISS | MISS |
| `images/10.png` | `4607004891717` | PASS | MISS |
