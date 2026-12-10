-- CRR upgrade: universal ingestion.
-- Run once in the Supabase SQL Editor, after supabase_provision_org_tables.sql.
-- Safe to run more than once. It only adds things; no data is changed or removed.

-- 1. Add one database column per spreadsheet column (orders, predictions and records tables)
CREATE OR REPLACE FUNCTION ensure_org_columns(
    p_table_name TEXT,
    p_columns JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_col RECORD;
    v_col_name TEXT;
    v_col_type TEXT;
    v_added TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF p_table_name !~ '^org_[a-z0-9_]{2,32}_(orders|predictions|records)$' THEN
        RAISE EXCEPTION 'Invalid target table name: %', p_table_name;
    END IF;

    FOR v_col IN SELECT * FROM jsonb_array_elements(p_columns)
    LOOP
        v_col_name := lower(regexp_replace(trim(v_col.value->>'name'), '[^a-zA-Z0-9_]+', '_', 'g'));
        v_col_type := upper(trim(COALESCE(v_col.value->>'type', 'TEXT')));

        IF v_col_name !~ '^[a-z][a-z0-9_]{1,50}$' THEN
            CONTINUE;
        END IF;

        IF v_col_type NOT IN ('TEXT', 'NUMERIC', 'INT', 'BOOLEAN', 'DATE') THEN
            v_col_type := 'TEXT';
        END IF;

        EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS %I %s', p_table_name, v_col_name, v_col_type);
        v_added := array_append(v_added, v_col_name);
    END LOOP;

    -- Make the API see the new columns immediately
    NOTIFY pgrst, 'reload schema';

    RETURN jsonb_build_object('success', true, 'table', p_table_name, 'columns_ensured', v_added);
END;
$$;

REVOKE EXECUTE ON FUNCTION ensure_org_columns(TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ensure_org_columns(TEXT, JSONB) TO service_role;

-- 2. Table for sheets that are not orders (contact lists, price lists, catalogues, stock, ...)
CREATE OR REPLACE FUNCTION ensure_org_records_table(
    p_org_slug TEXT,
    p_org_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_table TEXT;
BEGIN
    IF p_org_slug !~ '^[a-z0-9_]{2,32}$' THEN
        RAISE EXCEPTION 'Invalid organization slug: %', p_org_slug;
    END IF;
    v_table := format('org_%s_records', p_org_slug);

    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            organisation_id UUID NOT NULL DEFAULT %L::uuid,
            customer_id UUID REFERENCES crr_customers(id) ON DELETE SET NULL,
            source_name TEXT,
            row_number INT,
            source_record_id TEXT,
            source_data JSONB DEFAULT ''{}''::jsonb,
            custom_fields JSONB DEFAULT ''{}''::jsonb,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            UNIQUE (source_record_id)
        )', v_table, p_org_id);

    -- Row level security on with no public policy: only the server (service role) can access it
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_table);

    NOTIFY pgrst, 'reload schema';

    RETURN jsonb_build_object('success', true, 'table', v_table);
END;
$$;

REVOKE EXECUTE ON FUNCTION ensure_org_records_table(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ensure_org_records_table(TEXT, UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
