export const SUPABASE_SQL_SCHEMA = `-- Operations Pod SaaS - Hybrid Multi-Org Provisioning RPC
-- Uses your existing shared tables:
--   crr_organizations, crr_sheets_config, crr_customers, crr_contacts, crr_quotations
-- And creates 3 dedicated per-org tables for every new organization:
--   org_<slug>_orders
--   org_<slug>_predictions
--   org_<slug>_outreach

-- Ensure at least one system owner user exists in auth.users so
-- crr_organizations.created_by and crr_organization_members.user_id always have a valid UUID
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM auth.users LIMIT 1) THEN
        INSERT INTO auth.users (
            id,
            instance_id,
            aud,
            role,
            email,
            encrypted_password,
            email_confirmed_at,
            created_at,
            updated_at
        )
        VALUES (
            '00000000-0000-0000-0000-000000000001'::uuid,
            '00000000-0000-0000-0000-000000000000'::uuid,
            'authenticated',
            'authenticated',
            'admin@operationspod.local',
            '',
            NOW(),
            NOW(),
            NOW()
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION provision_org_tables(
    p_org_name TEXT,
    p_org_slug TEXT,
    p_industry TEXT DEFAULT '',
    p_currency TEXT DEFAULT 'USD',
    p_prediction_window_days INT DEFAULT 7,
    p_sales_contact TEXT DEFAULT '',
    p_n8n_webhook TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_slug TEXT;
    v_org_id UUID;
    v_created_by UUID;
    t_orders TEXT;
    t_predictions TEXT;
    t_outreach TEXT;
    v_tables JSONB;
    v_tbl TEXT;
BEGIN
    SELECT COALESCE(
        auth.uid(),
        (SELECT id FROM auth.users ORDER BY created_at ASC LIMIT 1)
    ) INTO v_created_by;
    -- Strictly sanitize slug to lowercase alphanumeric + underscores
    v_slug := lower(regexp_replace(trim(p_org_slug), '[^a-zA-Z0-9_]+', '_', 'g'));
    v_slug := regexp_replace(v_slug, '^_+|_+$', '', 'g');
    IF length(v_slug) < 2 THEN
        RAISE EXCEPTION 'Organization slug must be at least 2 alphanumeric characters';
    END IF;
    v_slug := left(v_slug, 32);

    t_orders      := format('org_%s_orders', v_slug);
    t_predictions := format('org_%s_predictions', v_slug);
    t_outreach    := format('org_%s_outreach', v_slug);

    v_tables := jsonb_build_object(
        'orders', t_orders,
        'predictions', t_predictions,
        'outreach', t_outreach
    );

    -- 1. Insert or update organization in existing crr_organizations table
    SELECT id INTO v_org_id
    FROM crr_organizations
    WHERE settings->>'org_slug' = v_slug
    LIMIT 1;

    IF v_org_id IS NULL THEN
        INSERT INTO crr_organizations (
            organization_name,
            legal_entity_name,
            industry_vertical,
            currency,
            prediction_window_days,
            salesperson_notification_contact,
            created_by,
            settings
        )
        VALUES (
            p_org_name,
            p_org_name,
            p_industry,
            p_currency,
            p_prediction_window_days,
            p_sales_contact,
            v_created_by,
            jsonb_build_object(
                'org_slug', v_slug,
                'n8n_webhook_url', p_n8n_webhook,
                'tables', v_tables
            )
        )
        RETURNING id INTO v_org_id;
    ELSE
        UPDATE crr_organizations
        SET organization_name = p_org_name,
            industry_vertical = p_industry,
            currency = p_currency,
            prediction_window_days = p_prediction_window_days,
            salesperson_notification_contact = p_sales_contact,
            settings = COALESCE(settings, '{}'::jsonb) || jsonb_build_object(
                'org_slug', v_slug,
                'n8n_webhook_url', p_n8n_webhook,
                'tables', v_tables
            ),
            updated_at = NOW()
        WHERE id = v_org_id;
    END IF;

    -- 2. Create org_<slug>_orders (matches crr_orders schema)
    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            organisation_id UUID NOT NULL DEFAULT %L::uuid,
            customer_id UUID REFERENCES crr_customers(id) ON DELETE CASCADE,
            order_number TEXT,
            order_line_number INT DEFAULT 1,
            order_date DATE,
            product_name TEXT,
            product_code TEXT,
            quantity NUMERIC,
            quantity_unit TEXT,
            unit_price NUMERIC,
            total_amount NUMERIC,
            currency TEXT DEFAULT ''USD'',
            order_status TEXT DEFAULT ''completed'',
            source_record_id TEXT,
            source_data JSONB DEFAULT ''{}''::jsonb,
            custom_fields JSONB DEFAULT ''{}''::jsonb,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW(),
            UNIQUE (source_record_id)
        )', t_orders, v_org_id);

    -- 3. Create org_<slug>_predictions (matches crr_predictions schema)
    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            organisation_id UUID NOT NULL DEFAULT %L::uuid,
            customer_id UUID REFERENCES crr_customers(id) ON DELETE CASCADE,
            prediction_date DATE DEFAULT CURRENT_DATE,
            last_order_date DATE,
            last_order_quantity NUMERIC,
            average_order_quantity NUMERIC,
            average_order_interval_days INT,
            predicted_next_order_date DATE,
            predicted_order_quantity NUMERIC,
            quantity_unit TEXT,
            cadence TEXT,
            trend TEXT,
            confidence_score NUMERIC,
            alert_type TEXT,
            tier TEXT,
            reasoning TEXT,
            action_message TEXT,
            prediction_status TEXT DEFAULT ''active'',
            pipeline_stage TEXT DEFAULT ''prediction_due'',
            customer_interest TEXT,
            interest_notes TEXT,
            assigned_salesperson TEXT,
            salesperson_rate NUMERIC,
            rate_currency TEXT DEFAULT ''USD'',
            product_data JSONB DEFAULT ''{}''::jsonb,
            custom_fields JSONB DEFAULT ''{}''::jsonb,
            processed_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW(),
            UNIQUE (customer_id)
        )', t_predictions, v_org_id);

    -- 4. Create org_<slug>_outreach (matches crr_outreach schema)
    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            organisation_id UUID NOT NULL DEFAULT %L::uuid,
            customer_id UUID REFERENCES crr_customers(id) ON DELETE CASCADE,
            prediction_id UUID,
            channel TEXT NOT NULL,
            direction TEXT DEFAULT ''outbound'',
            touchpoint_number INT DEFAULT 0,
            outreach_type TEXT,
            outreach_status TEXT DEFAULT ''scheduled'',
            message_content TEXT,
            response_message TEXT,
            sentiment TEXT,
            provider_message_id TEXT,
            contacted_at TIMESTAMPTZ,
            responded_at TIMESTAMPTZ,
            stop_outreach BOOLEAN DEFAULT false,
            metadata JSONB DEFAULT ''{}''::jsonb,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        )', t_outreach, v_org_id);

    -- 5. Row level security with no public policy: only the server (service role) has access
    FOREACH v_tbl IN ARRAY ARRAY[t_orders, t_predictions, t_outreach]
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_tbl);
        EXECUTE format('DROP POLICY IF EXISTS "Allow org access" ON %I', v_tbl);
    END LOOP;

    RETURN jsonb_build_object(
        'success', true,
        'org_id', v_org_id,
        'org_slug', v_slug,
        'tables', v_tables
    );
END;
$$;

REVOKE EXECUTE ON FUNCTION provision_org_tables(TEXT, TEXT, TEXT, TEXT, INT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION provision_org_tables(TEXT, TEXT, TEXT, TEXT, INT, TEXT, TEXT) TO service_role;

-- Dynamic AI Column Extension RPC: allows Claude AI to add domain-specific columns
-- to org_<slug>_orders or org_<slug>_predictions when needed by the uploaded dataset.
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
    IF p_table_name !~ '^org_[a-z0-9_]{2,32}_(orders|predictions)$' THEN
        RAISE EXCEPTION 'Invalid target table name: %', p_table_name;
    END IF;

    FOR v_col IN SELECT * FROM jsonb_array_elements(p_columns)
    LOOP
        v_col_name := lower(regexp_replace(trim(v_col.value->>'name'), '[^a-zA-Z0-9_]+', '_', 'g'));
        v_col_type := upper(trim(COALESCE(v_col.value->>'type', 'TEXT')));

        IF v_col_name !~ '^[a-z][a-z0-9_]{1,40}$' THEN
            CONTINUE;
        END IF;

        IF v_col_type NOT IN ('TEXT', 'NUMERIC', 'INT', 'BOOLEAN', 'DATE') THEN
            v_col_type := 'TEXT';
        END IF;

        EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS %I %s', p_table_name, v_col_name, v_col_type);
        v_added := array_append(v_added, v_col_name);
    END LOOP;

    RETURN jsonb_build_object('success', true, 'table', p_table_name, 'columns_ensured', v_added);
END;
$$;

REVOKE EXECUTE ON FUNCTION ensure_org_columns(TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ensure_org_columns(TEXT, JSONB) TO service_role;
`;
