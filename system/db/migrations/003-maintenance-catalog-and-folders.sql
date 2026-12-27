-- MADAR V3 Migration 003: Consolidate runtime maintenance DDL into versioned migration (FIX-028)
-- Additive and safe to run multiple times on empty or legacy PostgreSQL/PGlite schemas.

ALTER TABLE reasons
  ADD COLUMN IF NOT EXISTS action_meaning TEXT CHECK (action_meaning IN ('observation', 'assessment', 'required_work', 'executed_work', 'blocker')),
  ADD COLUMN IF NOT EXISTS is_countable BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS default_unit TEXT CHECK (default_unit IN ('piece', 'set'));

ALTER TABLE visit_reasons
  ADD COLUMN IF NOT EXISTS part_label TEXT CHECK (char_length(part_label) <= 200),
  ADD COLUMN IF NOT EXISTS detail_note TEXT,
  ADD COLUMN IF NOT EXISTS quantity NUMERIC(12,2) CHECK (quantity > 0),
  ADD COLUMN IF NOT EXISTS unit_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS quantity_justification TEXT;

ALTER TABLE card_reasons
  ADD COLUMN IF NOT EXISTS part_label TEXT CHECK (char_length(part_label) <= 200),
  ADD COLUMN IF NOT EXISTS detail_note TEXT,
  ADD COLUMN IF NOT EXISTS quantity NUMERIC(12,2) CHECK (quantity > 0),
  ADD COLUMN IF NOT EXISTS unit_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS quantity_justification TEXT;

ALTER TABLE file_links
  ADD COLUMN IF NOT EXISTS rotation_angle INTEGER NOT NULL DEFAULT 0 CHECK (rotation_angle IN (0, 90, 180, 270));

ALTER TABLE maintenance_cards
  ADD COLUMN IF NOT EXISTS public_note TEXT;

ALTER TABLE report_versions DROP CONSTRAINT IF EXISTS report_versions_report_kind_check;
ALTER TABLE report_versions ADD CONSTRAINT report_versions_report_kind_check CHECK (report_kind IN ('pdf', 'powerpoint', 'docx'));

CREATE TABLE IF NOT EXISTS maintenance_unmatched_folders (
  id UUID PRIMARY KEY,
  client_id UUID NOT NULL REFERENCES clients(id),
  order_id UUID NOT NULL REFERENCES maintenance_orders(id),
  month TEXT NOT NULL CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  folder_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  phase TEXT NOT NULL CHECK (phase IN ('before', 'after')),
  photo_count INTEGER NOT NULL DEFAULT 0 CHECK (photo_count >= 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'linked', 'ignored')),
  linked_card_id UUID REFERENCES maintenance_cards(id),
  linked_by UUID REFERENCES users(id),
  linked_at TIMESTAMPTZ,
  storage_manifest JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(storage_manifest) = 'array'),
  created_at TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  UNIQUE (order_id, folder_name)
);
