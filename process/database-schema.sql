-- Proposed Phase 2 Cloudflare D1 schema. Not wired into v0.1 runtime yet.
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS brands (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, brand_id TEXT REFERENCES brands(id), category TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS product_versions (
 id TEXT PRIMARY KEY, product_id TEXT NOT NULL REFERENCES products(id), variant_name TEXT,
 pack_size TEXT, package_version TEXT, ingredients_text TEXT, data_status TEXT NOT NULL DEFAULT 'unverified',
 first_seen_at TEXT, last_verified_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS product_identifiers (
 id TEXT PRIMARY KEY, product_version_id TEXT NOT NULL REFERENCES product_versions(id), identifier_type TEXT NOT NULL,
 identifier_value TEXT NOT NULL, UNIQUE(identifier_type, identifier_value, product_version_id)
);
CREATE TABLE IF NOT EXISTS data_sources (id TEXT PRIMARY KEY, name TEXT NOT NULL, source_url TEXT, licence_note TEXT);
CREATE TABLE IF NOT EXISTS product_sources (
 product_version_id TEXT NOT NULL REFERENCES product_versions(id), source_id TEXT NOT NULL REFERENCES data_sources(id),
 source_record_id TEXT, captured_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(product_version_id, source_id)
);
CREATE TABLE IF NOT EXISTS nutrients (id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, label TEXT NOT NULL, unit TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS nutrition_facts (
 id TEXT PRIMARY KEY, product_version_id TEXT NOT NULL REFERENCES product_versions(id), nutrient_id TEXT NOT NULL REFERENCES nutrients(id),
 basis TEXT NOT NULL DEFAULT '100g', amount REAL, source_id TEXT REFERENCES data_sources(id), confidence REAL
);
CREATE TABLE IF NOT EXISTS ingredients (id TEXT PRIMARY KEY, canonical_name TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS product_ingredients (
 product_version_id TEXT NOT NULL REFERENCES product_versions(id), ingredient_id TEXT NOT NULL REFERENCES ingredients(id),
 ingredient_order INTEGER NOT NULL, label_text TEXT, PRIMARY KEY(product_version_id, ingredient_order)
);
CREATE TABLE IF NOT EXISTS verification_events (
 id TEXT PRIMARY KEY, product_version_id TEXT NOT NULL REFERENCES product_versions(id), reviewer_id TEXT,
 status TEXT NOT NULL, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS scoring_methodologies (
 id TEXT PRIMARY KEY, version TEXT NOT NULL UNIQUE, description TEXT, effective_from TEXT NOT NULL, reviewed_by TEXT
);
CREATE TABLE IF NOT EXISTS score_results (
 id TEXT PRIMARY KEY, product_version_id TEXT NOT NULL REFERENCES product_versions(id), methodology_id TEXT NOT NULL REFERENCES scoring_methodologies(id),
 score INTEGER, components_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS user_preferences (
 user_id TEXT PRIMARY KEY, preferences_json TEXT NOT NULL DEFAULT '{}', language TEXT NOT NULL DEFAULT 'en', updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS baskets (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS basket_items (
 id TEXT PRIMARY KEY, basket_id TEXT NOT NULL REFERENCES baskets(id), product_version_id TEXT REFERENCES product_versions(id),
 quantity REAL, unit TEXT, identity_confirmed INTEGER NOT NULL DEFAULT 0
);
