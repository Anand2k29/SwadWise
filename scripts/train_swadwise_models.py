"""
Trains Swadwise's Indian packaged-food ML models and builds the normalized
852-SKU Indian catalogue + category nutrition benchmarks + barcode benchmark.

Outputs:
  - src/data/trainedModel.json   (TF-IDF + LogisticRegression weights & metrics)
  - src/data/indianCatalog.json  (Normalized 852-SKU Indian catalog & category benchmarks)
  - process/MODEL_REPORT.md      (Reproducible training & benchmark report)
"""

from __future__ import annotations

import csv
import json
import math
import re
import xml.etree.ElementTree as ET
from collections import Counter, defaultdict
from pathlib import Path

import cv2
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split

ROOT = Path(__file__).resolve().parent.parent
PACKAGED_CSV = (
    ROOT
    / "dataset"
    / "indian-packaged-foods-nutritional-composition"
    / "Indian Packaged Foods Nutritional Composition Data"
    / "packaged_foods_india.csv"
)
INDIAN_101_CSV = ROOT / "dataset" / "indian-food-101" / "indian_food.csv"
BARCODE_DIR = ROOT / "dataset" / "ocr-barcodes-detection"

OUT_MODEL = ROOT / "src" / "data" / "trainedModel.json"
OUT_CATALOG = ROOT / "src" / "data" / "indianCatalog.json"
OUT_REPORT = ROOT / "process" / "MODEL_REPORT.md"

CATEGORY_MAP = {
    "CHOCOLATE": "Chocolates & Sweets",
    "SWEETS": "Chocolates & Sweets",
    "SNACKS": "Snacks",
    "INSTANT FOOD": "Instant Food",
    "JUICE": "Beverages",
    "BISCUIT": "Biscuits",
    "ICEREAMES": "Ice Cream",
    "CAKE": "Bakery & Cakes",
    "WAFFLE": "Bakery & Cakes",
    "WAFER": "Bakery & Cakes",
    "SPREAD": "Spreads & Sauces",
    "SAUCE": "Spreads & Sauces",
    "DAIRY": "Dairy",
}


def parse_float(raw: str | None) -> float | None:
    if raw is None:
        return None
    s = str(raw).strip()
    if not s:
        return None
    try:
        val = float(s)
        return val if math.isfinite(val) and val >= 0 else None
    except ValueError:
        return None


def clean_ingredients_list(raw: str) -> list[str]:
    if not raw:
        return []
    parts = [p.strip() for p in re.split(r"[,;\n]", raw) if p.strip()]
    seen: set[str] = set()
    out: list[str] = []
    for p in parts:
        key = p.lower()
        if key not in seen and len(p) > 1:
            seen.add(key)
            out.append(p)
    return out[:40]


def normalize_per_100g(val: float | None, serving_g: float | None) -> float | None:
    if val is None or serving_g is None or serving_g <= 0:
        return None
    return round((val * 100.0) / serving_g, 2)


def export_tfidf_logreg(
    vectorizer: TfidfVectorizer,
    clf: LogisticRegression,
    classes: list[str],
) -> dict:
    vocab = {term: int(idx) for term, idx in vectorizer.vocabulary_.items()}
    idf = [round(float(x), 6) for x in vectorizer.idf_]
    coef = [[round(float(w), 6) for w in row] for row in clf.coef_]
    intercept = [round(float(b), 6) for b in clf.intercept_]
    return {
        "classes": classes,
        "vocabulary": vocab,
        "idf": idf,
        "coef": coef,
        "intercept": intercept,
        "ngramRange": list(vectorizer.ngram_range),
        "sublinearTf": bool(vectorizer.sublinear_tf),
    }


def train_and_build_catalog() -> dict:
    with open(PACKAGED_CSV, encoding="utf-8") as f:
        raw_rows = list(csv.DictReader(f))

    with open(INDIAN_101_CSV, encoding="utf-8") as f:
        dish_rows = list(csv.DictReader(f))

    catalog_items = []
    category_texts: list[str] = []
    category_labels: list[str] = []

    ing_texts: list[str] = []
    sugar_targets: list[int] = []
    satfat_targets: list[int] = []
    sodium_targets: list[int] = []

    cat_nutrition_pool: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))

    for idx, r in enumerate(raw_rows):
        name = (r.get("Item name") or "").strip()
        brand = (r.get("Brand_Name") or "").strip() or "Brand unavailable"
        raw_cat = (r.get("Category") or "").strip().upper()
        category = CATEGORY_MAP.get(raw_cat, raw_cat.title() or "Packaged food")
        sub_cat = (r.get("Sub_Category") or "").strip().title()
        ing_raw = (r.get("Ingredients") or "").strip()
        ingredients = clean_ingredients_list(ing_raw)
        serving_g = parse_float(r.get("Serving_Size_g")) or 100.0

        energy = normalize_per_100g(parse_float(r.get("Calories_kcal")), serving_g)
        sugar = normalize_per_100g(parse_float(r.get("Sugar_g")), serving_g)
        sat_fat = normalize_per_100g(parse_float(r.get("Saturated_Fat_g")), serving_g)
        sodium_raw = normalize_per_100g(parse_float(r.get("Sodium_mg")), serving_g)
        sodium = round(sodium_raw) if sodium_raw is not None else None
        fibre = normalize_per_100g(parse_float(r.get("Dietary_Fiber_g")), serving_g)
        protein = normalize_per_100g(parse_float(r.get("Proteins_g")), serving_g)

        source_label = (r.get("Source_of_Data") or "").strip()
        source = (
            f"Indian Packaged Foods Dataset (Kaggle · {source_label})"
            if source_label
            else "Indian Packaged Foods Dataset (Kaggle)"
        )

        catalog_items.append(
            {
                "id": f"in-{idx + 1}",
                "name": name,
                "brand": brand,
                "category": category,
                "subCategory": sub_cat,
                "size": f"{int(serving_g) if serving_g.is_integer() else serving_g} g serving",
                "ingredients": ingredients,
                "nutrition": {
                    "energy": energy,
                    "sugar": sugar,
                    "satFat": sat_fat,
                    "sodium": sodium,
                    "fibre": fibre,
                    "protein": protein,
                },
                "source": source,
                "updated": (r.get("Collection_Date") or "").strip() or "Kaggle v1",
            }
        )

        # Accumulate category benchmarks across non-null entries
        for k, v in [
            ("energy", energy),
            ("sugar", sugar),
            ("satFat", sat_fat),
            ("sodium", sodium),
            ("fibre", fibre),
            ("protein", protein),
        ]:
            if v is not None:
                cat_nutrition_pool[category][k].append(float(v))

        # Category classification sample
        cat_doc = f"{name} {brand} {sub_cat} {ing_raw}".strip()
        if cat_doc:
            category_texts.append(cat_doc)
            category_labels.append(category)

        # Ingredient-only HFSS risk classification samples (where nutrient present)
        if ing_raw and sugar is not None and sat_fat is not None and sodium is not None:
            ing_texts.append(ing_raw)
            sugar_targets.append(1 if sugar > 10.0 else 0)
            satfat_targets.append(1 if sat_fat > 4.0 else 0)
            sodium_targets.append(1 if sodium > 400.0 else 0)

    # 1. Train Category Classifier (TF-IDF + LogisticRegression)
    X_tr, X_te, y_tr, y_te = train_test_split(
        category_texts,
        category_labels,
        test_size=0.2,
        random_state=42,
        stratify=category_labels,
    )
    cat_vec = TfidfVectorizer(
        lowercase=True,
        ngram_range=(1, 2),
        min_df=2,
        max_features=1200,
        sublinear_tf=True,
        token_pattern=r"(?u)\b[a-zA-Z0-9]{2,}\b",
    )
    X_tr_vec = cat_vec.fit_transform(X_tr)
    X_te_vec = cat_vec.transform(X_te)

    cat_clf = LogisticRegression(C=3.0, max_iter=1000, class_weight="balanced", random_state=42)
    cat_clf.fit(X_tr_vec, y_tr)
    y_pred = cat_clf.predict(X_te_vec)

    cat_acc = float(accuracy_score(y_te, y_pred))
    cat_f1 = float(f1_score(y_te, y_pred, average="macro"))

    # Refit on all 852 SKUs after measuring held-out test metrics, plus 5-fold CV check
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=42)
    X_all_cat = cat_vec.fit_transform(category_texts)
    cv_scores = cross_val_score(
        LogisticRegression(C=3.0, max_iter=1000, class_weight="balanced", random_state=42),
        X_all_cat,
        category_labels,
        cv=cv,
        scoring="accuracy",
    )
    cat_clf_full = LogisticRegression(C=3.0, max_iter=1000, class_weight="balanced", random_state=42)
    cat_clf_full.fit(X_all_cat, category_labels)

    # 2. Train Ingredient-Pattern HFSS Risk Classifiers
    risk_models = {}
    risk_metrics = {}

    for risk_name, y_all in [
        ("highSugar", sugar_targets),
        ("highSatFat", satfat_targets),
        ("highSodium", sodium_targets),
    ]:
        rx_tr, rx_te, ry_tr, ry_te = train_test_split(
            ing_texts, y_all, test_size=0.2, random_state=42, stratify=y_all
        )
        r_vec = TfidfVectorizer(
            lowercase=True,
            ngram_range=(1, 2),
            min_df=2,
            max_features=900,
            sublinear_tf=True,
            token_pattern=r"(?u)\b[a-zA-Z0-9]{2,}\b",
        )
        rx_tr_m = r_vec.fit_transform(rx_tr)
        rx_te_m = r_vec.transform(rx_te)
        r_clf = LogisticRegression(C=2.0, max_iter=1000, class_weight="balanced", random_state=42)
        r_clf.fit(rx_tr_m, ry_tr)
        r_pred = r_clf.predict(rx_te_m)

        risk_metrics[risk_name] = {
            "samples": len(y_all),
            "positiveRate": round(sum(y_all) / len(y_all), 3),
            "testAccuracy": round(float(accuracy_score(ry_te, r_pred)), 4),
            "testPrecision": round(float(precision_score(ry_te, r_pred, zero_division=0)), 4),
            "testRecall": round(float(recall_score(ry_te, r_pred, zero_division=0)), 4),
            "testF1": round(float(f1_score(ry_te, r_pred, zero_division=0)), 4),
        }

        # Refit on full available ingredient rows for inference
        rx_all_m = r_vec.fit_transform(ing_texts)
        r_clf_full = LogisticRegression(C=2.0, max_iter=1000, class_weight="balanced", random_state=42)
        r_clf_full.fit(rx_all_m, y_all)
        # Keep positive-class coefficient row cleanly
        exported = export_tfidf_logreg(r_vec, r_clf_full, ["0", "1"])
        risk_models[risk_name] = exported

    # 3. Compute Category Nutrition Benchmarks (p25 / median / p75)
    benchmarks: dict[str, dict] = {}
    for cat, metrics_map in sorted(cat_nutrition_pool.items()):
        cat_entry: dict[str, dict[str, float] | int] = {
            "count": len(metrics_map.get("energy", [])),
        }
        for nutrient, vals in metrics_map.items():
            if len(vals) >= 3:
                arr = np.array(vals, dtype=float)
                cat_entry[nutrient] = {
                    "p25": round(float(np.percentile(arr, 25)), 1),
                    "median": round(float(np.percentile(arr, 50)), 1),
                    "p75": round(float(np.percentile(arr, 75)), 1),
                }
        benchmarks[cat] = cat_entry

    # 4. Mine top Indian culinary / INS ingredient frequency from both datasets
    ins_counts: Counter[str] = Counter()
    for item in catalog_items:
        joined = " ".join(item["ingredients"])
        for m in re.findall(r"\b(?:ins\s*)?(\d{3,4}(?:\([ivx]+\)|[a-z])?)\b", joined, flags=re.I):
            ins_counts[m.lower()] += 1

    dish_ingredients: Counter[str] = Counter()
    for d in dish_rows:
        for tok in (d.get("ingredients") or "").split(","):
            t = tok.strip().lower()
            if t:
                dish_ingredients[t] += 1

    model_payload = {
        "version": "1.0.0",
        "trainedOn": {
            "packagedSkus": len(catalog_items),
            "indianDishes": len(dish_rows),
        },
        "metrics": {
            "categoryClassifier": {
                "classes": len(cat_clf_full.classes_),
                "holdoutAccuracy": round(cat_acc, 4),
                "holdoutMacroF1": round(cat_f1, 4),
                "cv5MeanAccuracy": round(float(cv_scores.mean()), 4),
                "cv5StdAccuracy": round(float(cv_scores.std()), 4),
            },
            "hfssRiskSignals": risk_metrics,
        },
        "categoryModel": export_tfidf_logreg(
            cat_vec, cat_clf_full, [str(c) for c in cat_clf_full.classes_]
        ),
        "riskModels": risk_models,
        "topInsCodes": [{"code": k, "count": v} for k, v in ins_counts.most_common(25)],
        "topDishIngredients": [{"ingredient": k, "count": v} for k, v in dish_ingredients.most_common(25)],
    }

    catalog_payload = {
        "version": "1.0.0",
        "totalItems": len(catalog_items),
        "benchmarks": benchmarks,
        "items": catalog_items,
    }

    OUT_MODEL.write_text(json.dumps(model_payload, separators=(",", ":")), encoding="utf-8")
    OUT_CATALOG.write_text(json.dumps(catalog_payload, separators=(",", ":")), encoding="utf-8")

    return {
        "modelStats": model_payload["metrics"],
        "catalogCount": len(catalog_items),
        "dishCount": len(dish_rows),
        "modelBytes": OUT_MODEL.stat().st_size,
        "catalogBytes": OUT_CATALOG.stat().st_size,
    }


def benchmark_barcode_dataset() -> dict:
    tree = ET.parse(BARCODE_DIR / "annotations.xml")
    root = tree.getroot()
    detector = cv2.barcode.BarcodeDetector()

    total = 0
    full_hits = 0
    roi_hits = 0
    details = []

    for img_el in root.findall("image"):
        rel_name = img_el.attrib["name"]
        poly_el = img_el.find("polygon")
        if poly_el is None:
            continue
        attr = poly_el.find("attribute")
        expected = attr.text.strip() if attr is not None and attr.text else ""
        pts = [
            tuple(float(v) for v in pair.split(","))
            for pair in poly_el.attrib["points"].split(";")
        ]

        img_path = BARCODE_DIR / rel_name
        img = cv2.imread(str(img_path))
        if img is None:
            continue

        total += 1
        ok_full = False
        res_full = detector.detectAndDecodeWithType(img)
        decoded_full = res_full[1] if isinstance(res_full[0], bool) else res_full[0]
        if any(expected == str(d).strip() for d in (decoded_full or [])):
            ok_full = True
            full_hits += 1

        # Crop padded bounding box around polygon + contrast stretch
        xs = [p[0] for p in pts]
        ys = [p[1] for p in pts]
        h, w = img.shape[:2]
        pad = 80
        x1 = max(0, int(min(xs)) - pad)
        y1 = max(0, int(min(ys)) - pad)
        x2 = min(w, int(max(xs)) + pad)
        y2 = min(h, int(max(ys)) + pad)
        crop = img[y1:y2, x1:x2]

        ok_roi = False
        for candidate in [crop, cv2.rotate(crop, cv2.ROTATE_90_CLOCKWISE)]:
            gray = cv2.cvtColor(candidate, cv2.COLOR_BGR2GRAY)
            clahe = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8)).apply(gray)
            res_roi = detector.detectAndDecodeWithType(clahe)
            decoded_roi = res_roi[1] if isinstance(res_roi[0], bool) else res_roi[0]
            if any(expected == str(d).strip() for d in (decoded_roi or [])):
                ok_roi = True
                break
        if ok_roi:
            roi_hits += 1

        details.append(
            {
                "image": rel_name,
                "expected": expected,
                "fullFrameDecoded": ok_full,
                "roiContrastDecoded": ok_roi,
            }
        )

    return {
        "totalImages": total,
        "fullFrameDecoded": full_hits,
        "roiContrastDecoded": roi_hits,
        "details": details,
    }


def write_report(train_res: dict, barcode_res: dict) -> None:
    cat_m = train_res["modelStats"]["categoryClassifier"]
    risk_m = train_res["modelStats"]["hfssRiskSignals"]
    lines = [
        "# Swadwise Trained Models & Dataset Benchmark Report",
        "",
        "Generated directly by `scripts/train_swadwise_models.py` from the Kaggle datasets in `dataset/`.",
        "",
        "## 1. Datasets Used",
        f"- **Indian Packaged Foods (`packaged_foods_india.csv`):** {train_res['catalogCount']} SKUs normalized to per-100g (`src/data/indianCatalog.json`, {train_res['catalogBytes']:,} bytes).",
        f"- **Indian Food 101 (`indian_food.csv`):** {train_res['dishCount']} traditional dishes mined for culinary ingredient vocabulary.",
        f"- **OCR Barcodes Detection (`annotations.xml`):** {barcode_res['totalImages']} annotated high-resolution images benchmarked with OpenCV `BarcodeDetector`.",
        "",
        "## 2. Trained Model 1 — Indian Grocery Category Classifier",
        "- **Architecture:** TF-IDF (unigrams + bigrams, 1,200 features, sublinear TF) + balanced Logistic Regression exported to `src/data/trainedModel.json` (`{:,}` bytes total) for real-time browser/Worker inference.".format(train_res["modelBytes"]),
        f"- **Classes:** {cat_m['classes']} Indian grocery categories.",
        f"- **80/20 Stratified Holdout Accuracy:** {cat_m['holdoutAccuracy'] * 100:.2f}% (Macro-F1: {cat_m['holdoutMacroF1']:.3f}).",
        f"- **5-Fold Stratified Cross-Validation Accuracy:** {cat_m['cv5MeanAccuracy'] * 100:.2f}% ± {cat_m['cv5StdAccuracy'] * 100:.2f}%.",
        "",
        "## 3. Trained Model 2 — Ingredient-Pattern HFSS Risk Signal Estimators",
        "*(Used only as an advisory warning on OCR/unverified ingredient lists — never invents nutrition numbers or replaces pack verification.)*",
        "",
        "| Signal (per 100g threshold) | Samples | Positive Rate | Holdout Accuracy | Precision | Recall | F1 |",
        "|---|---:|---:|---:|---:|---:|---:|",
    ]
    for name, m in risk_m.items():
        lines.append(
            f"| `{name}` | {m['samples']} | {m['positiveRate']*100:.1f}% | {m['testAccuracy']*100:.2f}% | {m['testPrecision']:.3f} | {m['testRecall']:.3f} | {m['testF1']:.3f} |"
        )

    lines.extend(
        [
            "",
            "## 4. Barcode Decoder Benchmark (`dataset/ocr-barcodes-detection`)",
            f"- **Full uncropped 3024×4032 frame decode rate:** {barcode_res['fullFrameDecoded']} / {barcode_res['totalImages']}",
            f"- **Padded ROI crop + CLAHE contrast + 90° rotation decode rate:** {barcode_res['roiContrastDecoded']} / {barcode_res['totalImages']}",
            "",
            "| Image | Expected Code | Full Frame | ROI + CLAHE Contrast |",
            "|---|---|---|---|",
        ]
    )
    for d in barcode_res["details"]:
        lines.append(
            f"| `{d['image']}` | `{d['expected']}` | {'PASS' if d['fullFrameDecoded'] else 'MISS'} | {'PASS' if d['roiContrastDecoded'] else 'MISS'} |"
        )

    OUT_REPORT.write_text("\n".join(lines) + "\n", encoding="utf-8")


if __name__ == "__main__":
    train_res = train_and_build_catalog()
    barcode_res = benchmark_barcode_dataset()
    write_report(train_res, barcode_res)
    print(json.dumps({"training": train_res, "barcodeBenchmark": barcode_res}, indent=2))
