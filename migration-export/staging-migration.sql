-- ============================================================
-- STAGING MIGRATION — Ask Innovatr v1.1 Bug-Fix Release
-- ============================================================
-- Run this script on the staging database BEFORE deploying
-- the new code. It is fully idempotent — safe to re-run.
--
-- IMPORTANT NOTES:
--   • Staging uses "research_studies" not "studies"
--   • Do NOT run `npm run db:push` on staging — it would drop
--     the projects, ask_innovatr_messages, ask_innovatr_sessions
--     tables and 5 client_reports columns.
--   • Run this SQL via the Neon/Supabase console or psql.
-- ============================================================

BEGIN;

-- ── 1. NEW TABLES (all idempotent via IF NOT EXISTS) ─────────

-- Research Assistant: threads
CREATE TABLE IF NOT EXISTS ra_threads (
  id            VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       VARCHAR NOT NULL,
  company_id    VARCHAR,
  sources       VARCHAR(20) NOT NULL DEFAULT 'combined',
  title         TEXT,
  preview       TEXT,
  archived      BOOLEAN NOT NULL DEFAULT false,
  created_at    TIMESTAMP NOT NULL DEFAULT now(),
  updated_at    TIMESTAMP NOT NULL DEFAULT now()
);

-- Research Assistant: messages
CREATE TABLE IF NOT EXISTS ra_messages (
  id            VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id     VARCHAR NOT NULL,
  role          VARCHAR(10) NOT NULL,
  content       TEXT NOT NULL,
  meta          TEXT,
  token_count   INTEGER DEFAULT 0,
  created_at    TIMESTAMP NOT NULL DEFAULT now()
);

-- Research Assistant: per-company settings + global defaults
CREATE TABLE IF NOT EXISTS ra_settings (
  id                            VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id                    VARCHAR,
  is_enabled                    BOOLEAN NOT NULL DEFAULT true,
  monthly_token_budget          INTEGER NOT NULL DEFAULT 100000,
  tokens_used                   INTEGER NOT NULL DEFAULT 0,
  budget_reset_at               TIMESTAMP,
  system_prompt_override        TEXT,
  ra_tier                       VARCHAR,
  ai_provider                   VARCHAR,
  ai_model                      VARCHAR,
  ai_api_key                    TEXT,
  ai_base_url                   TEXT,
  max_tokens                    INTEGER NOT NULL DEFAULT 7500,
  credit_mode                   VARCHAR(20) NOT NULL DEFAULT 'queries',
  monthly_query_budget          INTEGER NOT NULL DEFAULT 100,
  queries_used                  INTEGER NOT NULL DEFAULT 0,
  enable_my_docs                BOOLEAN NOT NULL DEFAULT true,
  show_spend                    BOOLEAN NOT NULL DEFAULT true,
  show_tokens_left              BOOLEAN NOT NULL DEFAULT true,
  show_queries_left             BOOLEAN NOT NULL DEFAULT true,
  non_member_query_limit        INTEGER NOT NULL DEFAULT 25,
  member_query_limit            INTEGER NOT NULL DEFAULT 25,
  query_budget_overridden       BOOLEAN NOT NULL DEFAULT false,
  max_aggregate_chars           INTEGER NOT NULL DEFAULT 300000,
  max_client_reports_in_context INTEGER NOT NULL DEFAULT 6,
  max_studies_in_context        INTEGER NOT NULL DEFAULT 8,
  max_trend_results_in_context  INTEGER NOT NULL DEFAULT 8,
  max_extracted_text_per_doc    INTEGER NOT NULL DEFAULT 6000,
  max_citations_per_source      INTEGER NOT NULL DEFAULT 2,
  max_total_citations           INTEGER NOT NULL DEFAULT 6,
  max_chat_history_exchanges    INTEGER NOT NULL DEFAULT 5,
  created_at                    TIMESTAMP NOT NULL DEFAULT now(),
  updated_at                    TIMESTAMP NOT NULL DEFAULT now()
);

-- Research Assistant: editable system-prompt templates
CREATE TABLE IF NOT EXISTS ra_prompt_templates (
  key        VARCHAR PRIMARY KEY,
  body       TEXT NOT NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT now()
);

-- Research Assistant: budget-alert notification log
CREATE TABLE IF NOT EXISTS ra_notification_log (
  id                   VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id           VARCHAR,
  company_name         TEXT,
  pct_used             INTEGER NOT NULL,
  tokens_used          INTEGER NOT NULL,
  monthly_token_budget INTEGER NOT NULL,
  ra_tier              VARCHAR,
  sent_at              TIMESTAMP NOT NULL DEFAULT now()
);

-- PDF text extraction cache (library + client reports)
CREATE TABLE IF NOT EXISTS report_extracts (
  id                VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  source_type       VARCHAR(20) NOT NULL,
  source_id         VARCHAR NOT NULL,
  file_name         TEXT NOT NULL DEFAULT '',
  storage_path      TEXT NOT NULL DEFAULT '',
  page_count        INTEGER,
  word_count        INTEGER,
  extracted_text    TEXT,
  status            VARCHAR(20) NOT NULL DEFAULT 'pending',
  extraction_method VARCHAR(20),
  error_message     TEXT,
  extracted_at      TIMESTAMP,
  created_at        TIMESTAMP NOT NULL DEFAULT now()
);

-- Data Manager: admin-uploaded documents pipeline
CREATE TABLE IF NOT EXISTS data_manager_documents (
  id                  VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  original_name       TEXT NOT NULL,
  friendly_name       TEXT,
  file_type           VARCHAR(10) NOT NULL,
  mime_type           TEXT NOT NULL,
  file_size_bytes     INTEGER,
  extracted_text      TEXT,
  page_count          INTEGER,
  character_count     INTEGER,
  ai_summary          TEXT,
  detected_industry   TEXT,
  meta_tags           JSONB DEFAULT '[]'::jsonb,
  extraction_status   VARCHAR(20) NOT NULL DEFAULT 'uploaded',
  extraction_method   VARCHAR(20),
  ai_ready            BOOLEAN NOT NULL DEFAULT false,
  error_message       TEXT,
  file_url            TEXT,
  storage_key         TEXT,
  doc_type            VARCHAR(10) NOT NULL DEFAULT 'trend',
  report_category     VARCHAR(20),
  company_id          VARCHAR,
  pushed_to_library   BOOLEAN NOT NULL DEFAULT false,
  pushed_report_id    VARCHAR,
  uploaded_at         TIMESTAMP NOT NULL DEFAULT now(),
  extracted_at        TIMESTAMP,
  analysed_at         TIMESTAMP,
  created_at          TIMESTAMP NOT NULL DEFAULT now(),
  updated_at          TIMESTAMP NOT NULL DEFAULT now()
);

-- Member self-service document uploads
CREATE TABLE IF NOT EXISTS member_documents (
  id                VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id        VARCHAR NOT NULL,
  user_id           VARCHAR NOT NULL,
  title             TEXT NOT NULL,
  filename          TEXT NOT NULL,
  file_size         INTEGER,
  mime_type         TEXT NOT NULL,
  storage_path      TEXT NOT NULL,
  extracted_text    TEXT,
  page_count        INTEGER,
  extraction_method VARCHAR(20),
  ai_summary        TEXT,
  ai_tags           TEXT[] DEFAULT '{}',
  status            VARCHAR(20) NOT NULL DEFAULT 'pending',
  is_ai_ready       BOOLEAN NOT NULL DEFAULT false,
  error_message     TEXT,
  created_at        TIMESTAMP NOT NULL DEFAULT now(),
  updated_at        TIMESTAMP NOT NULL DEFAULT now()
);

-- Document-to-document links (Data Manager)
CREATE TABLE IF NOT EXISTS document_links (
  id             VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  source_doc_id  VARCHAR NOT NULL REFERENCES data_manager_documents(id) ON DELETE CASCADE,
  target_doc_id  VARCHAR NOT NULL REFERENCES data_manager_documents(id) ON DELETE CASCADE,
  created_at     TIMESTAMP NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS document_links_pair_idx
  ON document_links (source_doc_id, target_doc_id);


-- ── 2. ADD COLUMNS TO EXISTING TABLES (idempotent) ──────────

-- reports: Data Manager AI enrichment columns
ALTER TABLE reports ADD COLUMN IF NOT EXISTS dm_available     BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS dm_analysed_at   TIMESTAMP;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS dm_ai_summary    TEXT;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS dm_ai_industry   TEXT;
-- dm_meta_tags added as text[] below then migrated to jsonb

-- research_studies: Data Manager AI enrichment columns
-- (staging uses "research_studies", not "studies")
ALTER TABLE research_studies ADD COLUMN IF NOT EXISTS dm_available    BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE research_studies ADD COLUMN IF NOT EXISTS dm_analysed_at  TIMESTAMP;
ALTER TABLE research_studies ADD COLUMN IF NOT EXISTS dm_ai_summary   TEXT;
ALTER TABLE research_studies ADD COLUMN IF NOT EXISTS dm_ai_industry  TEXT;
-- dm_meta_tags added as text[] below then migrated to jsonb

-- companies: columns added in v1.1
ALTER TABLE companies ADD COLUMN IF NOT EXISTS company_size   TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS pulse_industry TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS deal_details   JSONB;

-- client_reports: extracted text for AI context (flagged by staging audit)
ALTER TABLE client_reports ADD COLUMN IF NOT EXISTS extracted_text TEXT;

-- client_report_data_files: extraction fields (already in schema, safe if already present)
ALTER TABLE client_report_data_files ADD COLUMN IF NOT EXISTS extracted_text TEXT;
ALTER TABLE client_report_data_files ADD COLUMN IF NOT EXISTS page_count     INTEGER;


-- ── 3. dm_meta_tags COLUMN + TYPE MIGRATION ──────────────────
-- Adds column if missing, then migrates text[] → jsonb.
-- The DO block is idempotent: skips if already jsonb.

DO $$
BEGIN
  -- reports.dm_meta_tags
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'reports' AND column_name = 'dm_meta_tags'
  ) THEN
    ALTER TABLE reports ADD COLUMN dm_meta_tags TEXT[] DEFAULT '{}';
  END IF;

  IF (SELECT data_type FROM information_schema.columns
      WHERE table_name = 'reports' AND column_name = 'dm_meta_tags') = 'ARRAY' THEN
    ALTER TABLE reports ALTER COLUMN dm_meta_tags DROP DEFAULT;
    ALTER TABLE reports ALTER COLUMN dm_meta_tags
      TYPE JSONB USING COALESCE(array_to_json(dm_meta_tags)::jsonb, '[]'::jsonb);
    ALTER TABLE reports ALTER COLUMN dm_meta_tags SET DEFAULT '[]'::jsonb;
  END IF;
END $$;

DO $$
BEGIN
  -- research_studies.dm_meta_tags
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'research_studies' AND column_name = 'dm_meta_tags'
  ) THEN
    ALTER TABLE research_studies ADD COLUMN dm_meta_tags TEXT[] DEFAULT '{}';
  END IF;

  IF (SELECT data_type FROM information_schema.columns
      WHERE table_name = 'research_studies' AND column_name = 'dm_meta_tags') = 'ARRAY' THEN
    ALTER TABLE research_studies ALTER COLUMN dm_meta_tags DROP DEFAULT;
    ALTER TABLE research_studies ALTER COLUMN dm_meta_tags
      TYPE JSONB USING COALESCE(array_to_json(dm_meta_tags)::jsonb, '[]'::jsonb);
    ALTER TABLE research_studies ALTER COLUMN dm_meta_tags SET DEFAULT '[]'::jsonb;
  END IF;
END $$;


-- ── 4. VERIFY (run after migration to confirm) ───────────────
-- SELECT table_name, column_name, data_type
-- FROM information_schema.columns
-- WHERE table_name IN ('reports','research_studies','ra_settings','data_manager_documents')
--   AND column_name IN ('dm_meta_tags','enable_my_docs','meta_tags')
-- ORDER BY table_name, column_name;

COMMIT;
