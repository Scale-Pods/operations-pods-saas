-- ============================================================================
-- Operations Pod SaaS - P3: Document Verification & Audit Control Schema
-- ============================================================================
-- Run once in the Supabase SQL Editor (after supabase_provision_org_tables.sql).
-- Safe to run multiple times (idempotent).
--
-- Architecture:
--   1. Shared control, config, master-data & metering tables (prefix: audit_*)
--      scoped by organisation_id, legal_entity_id, and stock_book_id.
--   2. Per-organization isolated tables (org_<slug>_audit_*) provisioned via
--      provision_org_audit_tables(p_org_slug, p_org_id) + dynamic column
--      expansion via ensure_org_audit_columns(p_table_name, p_columns).
--   3. Security lockdown: RLS enabled, access restricted to service_role
--      (no mutation triggers yet so you can freely reset test data in SQL Editor).
-- ============================================================================

-- 1. Legal Entities & Stock Books per Organization (tags set once, never merged)
CREATE TABLE IF NOT EXISTS public.audit_legal_entities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    entity_code TEXT NOT NULL,
    legal_name TEXT NOT NULL,
    tax_registration_no TEXT DEFAULT '', -- e.g. GSTIN / VAT / EIN
    country_code TEXT NOT NULL DEFAULT 'IN',
    registered_address JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_default BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organisation_id, entity_code)
);

CREATE TABLE IF NOT EXISTS public.audit_stock_books (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    legal_entity_id UUID NOT NULL REFERENCES public.audit_legal_entities(id) ON DELETE CASCADE,
    book_code TEXT NOT NULL,
    book_name TEXT NOT NULL,
    location_details JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_default BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organisation_id, legal_entity_id, book_code)
);

-- 2. Dynamic Audit Profiles (per Organization / Legal Entity / Stock Book)
CREATE TABLE IF NOT EXISTS public.audit_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    legal_entity_id UUID REFERENCES public.audit_legal_entities(id) ON DELETE SET NULL,
    stock_book_id UUID REFERENCES public.audit_stock_books(id) ON DELETE SET NULL,
    profile_name TEXT NOT NULL DEFAULT 'Default Audit Profile',
    industry_vertical TEXT NOT NULL DEFAULT 'general',
    plan_tier TEXT NOT NULL DEFAULT 'growth' CHECK (plan_tier IN ('free', 'basic', 'growth', 'enterprise')),
    enabled_flows JSONB NOT NULL DEFAULT '{"purchase": true, "sales": false}'::jsonb,
    -- Dynamic item specification fields (e.g. batch, expiry, serial, grade, dimensions, etc.)
    item_schema JSONB NOT NULL DEFAULT '[]'::jsonb,
    -- Unit conversion map relative to canonical base units (e.g. {"MT": {"base": "KG", "factor": 1000}})
    unit_conversions JSONB NOT NULL DEFAULT '{"KG": {"base": "KG", "factor": 1}, "MT": {"base": "KG", "factor": 1000}, "PCS": {"base": "PCS", "factor": 1}}'::jsonb,
    approved_bill_to_locations JSONB NOT NULL DEFAULT '[]'::jsonb,
    approved_ship_to_locations JSONB NOT NULL DEFAULT '[]'::jsonb,
    tolerances JSONB NOT NULL DEFAULT '{
        "quantity_abs": 300,
        "quantity_unit": "KG",
        "quantity_pct": 2.0,
        "weight_abs": 300,
        "weight_pct": 2.0,
        "date_days": 1,
        "rate_variance_pct": 0.0,
        "hsn_prefix_digits": 4,
        "min_ocr_confidence": 0.75
    }'::jsonb,
    risk_tier_rules JSONB NOT NULL DEFAULT '{
        "high_amount_threshold": 500000,
        "require_note_on_high_risk": true,
        "batch_approve_clean_known_vendor": true
    }'::jsonb,
    gst_config JSONB NOT NULL DEFAULT '{
        "enabled": false,
        "gstin": "",
        "direct_pull_permitted": false,
        "monthly_upload_fallback": true
    }'::jsonb,
    n8n_webhook_url TEXT DEFAULT '',
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organisation_id, legal_entity_id, stock_book_id)
);

-- 3. Document Type Templates (global system defaults + per-org custom document types)
CREATE TABLE IF NOT EXISTS public.audit_document_types (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation_id UUID REFERENCES public.crr_organizations(id) ON DELETE CASCADE, -- NULL = platform template
    code TEXT NOT NULL,
    display_name TEXT NOT NULL,
    flow TEXT NOT NULL CHECK (flow IN ('purchase', 'sales', 'both')),
    min_plan TEXT NOT NULL DEFAULT 'growth' CHECK (min_plan IN ('growth', 'enterprise')),
    -- Array of { key, label, data_type, comparison_mode, required, aliases }
    field_schema JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_system BOOLEAN NOT NULL DEFAULT false,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS audit_document_types_sys_uidx
    ON public.audit_document_types (code)
    WHERE organisation_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS audit_document_types_org_uidx
    ON public.audit_document_types (organisation_id, code)
    WHERE organisation_id IS NOT NULL;

-- 4. Master Parties (Vendors, Customers, Brokers, Transporters) & Master Items
CREATE TABLE IF NOT EXISTS public.audit_master_parties (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    legal_entity_id UUID REFERENCES public.audit_legal_entities(id) ON DELETE SET NULL,
    party_type TEXT NOT NULL CHECK (party_type IN ('vendor', 'customer', 'broker', 'transporter')),
    party_code TEXT DEFAULT '',
    canonical_name TEXT NOT NULL,
    aliases TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    tax_id TEXT DEFAULT '', -- e.g. GSTIN / VAT
    pan TEXT DEFAULT '',
    approved_addresses JSONB NOT NULL DEFAULT '[]'::jsonb,
    payment_terms TEXT DEFAULT '',
    is_approved BOOLEAN NOT NULL DEFAULT true,
    custom_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS audit_master_parties_org_idx
    ON public.audit_master_parties (organisation_id, party_type);

CREATE TABLE IF NOT EXISTS public.audit_master_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    legal_entity_id UUID REFERENCES public.audit_legal_entities(id) ON DELETE SET NULL,
    item_code TEXT NOT NULL,
    canonical_name TEXT NOT NULL,
    aliases TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    classification_code TEXT DEFAULT '', -- e.g. HSN / SAC / SKU category
    default_unit TEXT NOT NULL DEFAULT 'KG',
    min_rate NUMERIC,
    max_rate NUMERIC,
    currency TEXT NOT NULL DEFAULT 'INR',
    specs JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organisation_id, item_code)
);

-- 5. Shared Document-Page Metering & Credit Wallet Ledger (append-only)
CREATE TABLE IF NOT EXISTS public.audit_usage_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    product_code TEXT NOT NULL DEFAULT 'P3' CHECK (product_code IN ('P3', 'P4')),
    unit_type TEXT NOT NULL DEFAULT 'document_page',
    entry_type TEXT NOT NULL CHECK (entry_type IN ('monthly_pool_reset', 'topup_pack', 'page_consumption', 'adjustment', 'expiry')),
    billing_period TEXT NOT NULL, -- e.g. '2026-12'
    pages_delta INT NOT NULL,     -- positive for grants/topups, negative for consumption
    pool_limit INT NOT NULL DEFAULT 0, -- Growth: 500, Enterprise: 5000
    is_topup BOOLEAN NOT NULL DEFAULT false,
    expires_at TIMESTAMPTZ,       -- top-up packs expire after 12 months
    reference_run_id UUID,
    reference_doc_id UUID,
    notes TEXT DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS audit_usage_ledger_org_period_idx
    ON public.audit_usage_ledger (organisation_id, billing_period, created_at DESC);

-- 6. Seed Default System Document Types (industry-agnostic, extensible per org)
INSERT INTO public.audit_document_types (organisation_id, code, display_name, flow, min_plan, field_schema, is_system)
VALUES
    (NULL, 'po', 'Purchase Order (PO)', 'purchase', 'growth', '[
        {"key": "doc_number", "label": "PO Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "doc_date", "label": "PO Date", "data_type": "date", "comparison_mode": "tolerance", "required": true},
        {"key": "party_name", "label": "Supplier Name", "data_type": "text", "comparison_mode": "fuzzy", "required": true},
        {"key": "party_tax_id", "label": "Supplier Tax ID / GSTIN", "data_type": "text", "comparison_mode": "strict", "required": false},
        {"key": "total_amount", "label": "Total Amount", "data_type": "numeric", "comparison_mode": "tolerance", "required": true}
    ]'::jsonb, true),
    (NULL, 'invoice', 'Purchase Invoice', 'purchase', 'growth', '[
        {"key": "doc_number", "label": "Invoice Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "doc_date", "label": "Invoice Date", "data_type": "date", "comparison_mode": "tolerance", "required": true},
        {"key": "party_name", "label": "Supplier Name", "data_type": "text", "comparison_mode": "fuzzy", "required": true},
        {"key": "party_tax_id", "label": "Supplier Tax ID / GSTIN", "data_type": "text", "comparison_mode": "strict", "required": false},
        {"key": "bill_to", "label": "Bill To Location", "data_type": "text", "comparison_mode": "fuzzy", "required": false},
        {"key": "ship_to", "label": "Ship To Location", "data_type": "text", "comparison_mode": "fuzzy", "required": false},
        {"key": "classification_code", "label": "HSN / Item Code", "data_type": "text", "comparison_mode": "strict", "required": false},
        {"key": "traceability_key", "label": "Batch / Lot / Heat Key", "data_type": "text", "comparison_mode": "strict", "required": false},
        {"key": "quantity", "label": "Quantity", "data_type": "numeric", "comparison_mode": "tolerance", "required": true},
        {"key": "weight", "label": "Weight", "data_type": "numeric", "comparison_mode": "tolerance", "required": false},
        {"key": "total_amount", "label": "Total Amount", "data_type": "numeric", "comparison_mode": "tolerance", "required": true}
    ]'::jsonb, true),
    (NULL, 'packing_list', 'Packing List', 'purchase', 'growth', '[
        {"key": "invoice_number", "label": "Invoice Reference", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "quantity", "label": "Packed Quantity", "data_type": "numeric", "comparison_mode": "tolerance", "required": true},
        {"key": "weight", "label": "Net / Gross Weight", "data_type": "numeric", "comparison_mode": "tolerance", "required": false},
        {"key": "traceability_key", "label": "Batch / Lot / Package Key", "data_type": "text", "comparison_mode": "strict", "required": false}
    ]'::jsonb, true),
    (NULL, 'quality_cert', 'Quality / Mill Test Certificate (MTC / CoA)', 'purchase', 'growth', '[
        {"key": "doc_number", "label": "Certificate Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "traceability_key", "label": "Batch / Lot / Heat Key", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "quantity", "label": "Certified Quantity", "data_type": "numeric", "comparison_mode": "tolerance", "required": false}
    ]'::jsonb, true),
    (NULL, 'grn', 'Goods Received Note (GRN)', 'purchase', 'growth', '[
        {"key": "doc_number", "label": "GRN Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "invoice_number", "label": "Supplier Invoice Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "doc_date", "label": "Receiving Date", "data_type": "date", "comparison_mode": "tolerance", "required": true},
        {"key": "traceability_key", "label": "Batch / Lot / Heat Key", "data_type": "text", "comparison_mode": "strict", "required": false},
        {"key": "quantity", "label": "Received Quantity", "data_type": "numeric", "comparison_mode": "tolerance", "required": true},
        {"key": "total_amount", "label": "GRN Amount", "data_type": "numeric", "comparison_mode": "tolerance", "required": false}
    ]'::jsonb, true),
    (NULL, 'eway_bill', 'E-Way Bill', 'both', 'enterprise', '[
        {"key": "doc_number", "label": "E-Way Bill Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "doc_date", "label": "E-Way Bill Date", "data_type": "date", "comparison_mode": "tolerance", "required": true},
        {"key": "invoice_number", "label": "Invoice Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "vehicle_number", "label": "Vehicle Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "weight", "label": "Weight / Quantity", "data_type": "numeric", "comparison_mode": "tolerance", "required": false},
        {"key": "total_amount", "label": "Total Amount", "data_type": "numeric", "comparison_mode": "tolerance", "required": true}
    ]'::jsonb, true),
    (NULL, 'lr', 'Lorry Receipt (LR)', 'both', 'enterprise', '[
        {"key": "doc_number", "label": "LR Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "doc_date", "label": "LR Date", "data_type": "date", "comparison_mode": "tolerance", "required": false},
        {"key": "invoice_number", "label": "Invoice Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "vehicle_number", "label": "Vehicle Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "weight", "label": "Weight", "data_type": "numeric", "comparison_mode": "tolerance", "required": true}
    ]'::jsonb, true),
    (NULL, 'sales_order', 'Sales Order (SO)', 'sales', 'enterprise', '[
        {"key": "doc_number", "label": "SO Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "party_order_number", "label": "Customer PO / Reference", "data_type": "text", "comparison_mode": "strict", "required": false},
        {"key": "party_name", "label": "Customer Name", "data_type": "text", "comparison_mode": "fuzzy", "required": true},
        {"key": "quantity", "label": "Approved Quantity", "data_type": "numeric", "comparison_mode": "tolerance", "required": true},
        {"key": "unit_rate", "label": "Approved Unit Rate", "data_type": "numeric", "comparison_mode": "strict", "required": true}
    ]'::jsonb, true),
    (NULL, 'work_order', 'Work / Production Order (WO)', 'sales', 'enterprise', '[
        {"key": "doc_number", "label": "WO Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "so_number", "label": "Linked SO Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "quantity", "label": "Production / Dispatch Quantity", "data_type": "numeric", "comparison_mode": "tolerance", "required": true},
        {"key": "traceability_key", "label": "Batch / Lot Key", "data_type": "text", "comparison_mode": "strict", "required": false}
    ]'::jsonb, true),
    (NULL, 'sales_invoice', 'Sales Invoice', 'sales', 'enterprise', '[
        {"key": "doc_number", "label": "Sales Invoice Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "so_number", "label": "Linked SO / Order Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "party_name", "label": "Customer Name", "data_type": "text", "comparison_mode": "fuzzy", "required": true},
        {"key": "party_tax_id", "label": "Customer Tax ID / GSTIN", "data_type": "text", "comparison_mode": "strict", "required": false},
        {"key": "quantity", "label": "Invoiced Quantity", "data_type": "numeric", "comparison_mode": "tolerance", "required": true},
        {"key": "unit_rate", "label": "Invoiced Unit Rate", "data_type": "numeric", "comparison_mode": "strict", "required": true},
        {"key": "total_amount", "label": "Invoice Total", "data_type": "numeric", "comparison_mode": "tolerance", "required": true}
    ]'::jsonb, true),
    (NULL, 'erp_record', 'ERP / Tally / Sheet Record', 'both', 'growth', '[
        {"key": "order_number", "label": "Order / Reference Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "party_name", "label": "Party Name", "data_type": "text", "comparison_mode": "fuzzy", "required": true},
        {"key": "quantity", "label": "Recorded Quantity", "data_type": "numeric", "comparison_mode": "tolerance", "required": true},
        {"key": "unit_rate", "label": "Recorded Rate", "data_type": "numeric", "comparison_mode": "strict", "required": false}
    ]'::jsonb, true),
    (NULL, 'gate_pass', 'Gate Pass', 'both', 'enterprise', '[
        {"key": "doc_number", "label": "Gate Pass Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "doc_date", "label": "Gate Pass Date", "data_type": "date", "comparison_mode": "tolerance", "required": true},
        {"key": "so_number", "label": "SO / PO Reference", "data_type": "text", "comparison_mode": "strict", "required": false},
        {"key": "party_name", "label": "Party Name", "data_type": "text", "comparison_mode": "fuzzy", "required": false},
        {"key": "vehicle_number", "label": "Vehicle Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "traceability_key", "label": "Batch / Coil / Lot Key", "data_type": "text", "comparison_mode": "strict", "required": false},
        {"key": "quantity", "label": "Quantity", "data_type": "numeric", "comparison_mode": "tolerance", "required": false},
        {"key": "weight", "label": "Net / Gross Weight", "data_type": "numeric", "comparison_mode": "tolerance", "required": true}
    ]'::jsonb, true),
    (NULL, 'weight_slip', 'Weighbridge / Weight Slip', 'both', 'enterprise', '[
        {"key": "doc_number", "label": "Weight Slip Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "doc_date", "label": "Weighing Date", "data_type": "date", "comparison_mode": "tolerance", "required": true},
        {"key": "party_name", "label": "Party Name", "data_type": "text", "comparison_mode": "fuzzy", "required": false},
        {"key": "vehicle_number", "label": "Vehicle Number", "data_type": "text", "comparison_mode": "strict", "required": true},
        {"key": "weight", "label": "Net Weight", "data_type": "numeric", "comparison_mode": "tolerance", "required": true}
    ]'::jsonb, true)
ON CONFLICT DO NOTHING;

-- 7. Per-Organization P3 Table Provisioning RPC (mirrors provision_org_tables)
CREATE OR REPLACE FUNCTION public.provision_org_audit_tables(
    p_org_slug TEXT,
    p_org_id UUID,
    p_plan_tier TEXT DEFAULT 'growth',
    p_industry TEXT DEFAULT 'general'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_slug TEXT;
    v_plan TEXT;
    v_entity_id UUID;
    v_book_id UUID;
    t_runs TEXT;
    t_docs TEXT;
    t_checks TEXT;
    t_exceptions TEXT;
    t_approvals TEXT;
    t_gst TEXT;
    v_audit_tables JSONB;
    v_tbl TEXT;
BEGIN
    v_slug := lower(regexp_replace(trim(p_org_slug), '[^a-zA-Z0-9_]+', '_', 'g'));
    v_slug := regexp_replace(v_slug, '^_+|_+$', '', 'g');
    IF v_slug !~ '^[a-z0-9_]{2,32}$' THEN
        RAISE EXCEPTION 'Organization slug must be 2-32 lowercase alphanumeric/underscore characters';
    END IF;

    v_plan := CASE WHEN lower(trim(COALESCE(p_plan_tier, 'growth'))) IN ('free', 'basic', 'growth', 'enterprise')
        THEN lower(trim(p_plan_tier)) ELSE 'growth' END;

    t_runs       := format('org_%s_audit_runs', v_slug);
    t_docs       := format('org_%s_audit_documents', v_slug);
    t_checks     := format('org_%s_audit_checks', v_slug);
    t_exceptions := format('org_%s_audit_exceptions', v_slug);
    t_approvals  := format('org_%s_audit_approvals', v_slug);
    t_gst        := format('org_%s_audit_gst', v_slug);

    v_audit_tables := jsonb_build_object(
        'audit_runs', t_runs,
        'audit_documents', t_docs,
        'audit_checks', t_checks,
        'audit_exceptions', t_exceptions,
        'audit_approvals', t_approvals,
        'audit_gst', t_gst
    );

    -- Ensure default Legal Entity & Stock Book exist for this organization
    INSERT INTO public.audit_legal_entities (organisation_id, entity_code, legal_name, is_default)
    SELECT p_org_id, 'PRIMARY', COALESCE(NULLIF(trim(organization_name), ''), v_slug), true
    FROM public.crr_organizations WHERE id = p_org_id
    ON CONFLICT (organisation_id, entity_code) DO NOTHING;

    SELECT id INTO v_entity_id
    FROM public.audit_legal_entities
    WHERE organisation_id = p_org_id AND is_default = true
    LIMIT 1;

    IF v_entity_id IS NOT NULL THEN
        INSERT INTO public.audit_stock_books (organisation_id, legal_entity_id, book_code, book_name, is_default)
        VALUES (p_org_id, v_entity_id, 'MAIN', 'Main Stock Book', true)
        ON CONFLICT (organisation_id, legal_entity_id, book_code) DO NOTHING;

        SELECT id INTO v_book_id
        FROM public.audit_stock_books
        WHERE organisation_id = p_org_id AND legal_entity_id = v_entity_id AND is_default = true
        LIMIT 1;

        INSERT INTO public.audit_profiles (
            organisation_id, legal_entity_id, stock_book_id, industry_vertical, plan_tier, enabled_flows
        )
        VALUES (
            p_org_id,
            v_entity_id,
            v_book_id,
            COALESCE(NULLIF(trim(p_industry), ''), 'general'),
            v_plan,
            jsonb_build_object('purchase', true, 'sales', v_plan = 'enterprise')
        )
        ON CONFLICT (organisation_id, legal_entity_id, stock_book_id) DO NOTHING;
    END IF;

    -- Register table names on crr_organizations.settings.tables without overwriting existing P1 tables
    UPDATE public.crr_organizations
    SET settings = jsonb_set(
            COALESCE(settings, '{}'::jsonb),
            '{tables}',
            COALESCE(settings->'tables', '{}'::jsonb) || v_audit_tables,
            true
        ),
        updated_at = NOW()
    WHERE id = p_org_id;

    -- 7a. org_<slug>_audit_runs
    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            organisation_id UUID NOT NULL DEFAULT %L::uuid,
            legal_entity_id UUID NOT NULL,
            stock_book_id UUID NOT NULL,
            audit_type TEXT NOT NULL CHECK (audit_type IN (''purchase'', ''sales'')),
            reference_key TEXT NOT NULL,
            source_mode TEXT NOT NULL DEFAULT ''ocr'' CHECK (source_mode IN (''ocr'', ''manual'', ''sheet'', ''n8n'', ''erp'')),
            overall_status TEXT NOT NULL DEFAULT ''pending'' CHECK (overall_status IN (''pending'', ''match'', ''partial_match'', ''mismatch'', ''critical'', ''held_quota'')),
            risk_tier TEXT NOT NULL DEFAULT ''low'' CHECK (risk_tier IN (''low'', ''medium'', ''high'')),
            audit_score NUMERIC(5,2) NOT NULL DEFAULT 0,
            approval_status TEXT NOT NULL DEFAULT ''pending'' CHECK (approval_status IN (''pending'', ''pending_l1'', ''pending_l2'', ''pending_l3'', ''approved'', ''rejected'', ''correction_requested'')),
            required_approval_levels INT NOT NULL DEFAULT 1,
            current_approval_level INT NOT NULL DEFAULT 0,
            missing_documents JSONB NOT NULL DEFAULT ''[]''::jsonb,
            summary TEXT DEFAULT '''',
            ai_recommendation JSONB NOT NULL DEFAULT ''{}''::jsonb,
            p4_handoff_ready BOOLEAN NOT NULL DEFAULT false,
            p4_traceability_key TEXT DEFAULT '''',
            metadata JSONB NOT NULL DEFAULT ''{}''::jsonb,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (organisation_id, reference_key)
        )', t_runs, p_org_id);

    -- 7b. org_<slug>_audit_documents (APPEND-ONLY)
    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            organisation_id UUID NOT NULL DEFAULT %L::uuid,
            legal_entity_id UUID NOT NULL,
            stock_book_id UUID NOT NULL,
            audit_run_id UUID NOT NULL REFERENCES %I(id) ON DELETE CASCADE,
            doc_type TEXT NOT NULL,
            doc_number TEXT DEFAULT '''',
            doc_date DATE,
            party_name TEXT DEFAULT '''',
            party_tax_id TEXT DEFAULT '''',
            traceability_key TEXT DEFAULT '''',
            total_amount NUMERIC,
            currency TEXT DEFAULT ''INR'',
            source_mode TEXT NOT NULL DEFAULT ''ocr'' CHECK (source_mode IN (''ocr'', ''manual'', ''sheet'', ''n8n'', ''erp'')),
            file_name TEXT DEFAULT '''',
            storage_path TEXT DEFAULT '''',
            page_count INT NOT NULL DEFAULT 1,
            ocr_confidence NUMERIC(4,3),
            extracted_header JSONB NOT NULL DEFAULT ''{}''::jsonb,
            line_items JSONB NOT NULL DEFAULT ''[]''::jsonb,
            source_data JSONB NOT NULL DEFAULT ''{}''::jsonb,
            custom_fields JSONB NOT NULL DEFAULT ''{}''::jsonb,
            supersedes_document_id UUID REFERENCES %I(id),
            is_correction BOOLEAN NOT NULL DEFAULT false,
            correction_reason TEXT DEFAULT '''',
            created_by TEXT DEFAULT ''system'',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )', t_docs, p_org_id, t_runs, t_docs);

    -- 7c. org_<slug>_audit_checks
    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            organisation_id UUID NOT NULL DEFAULT %L::uuid,
            audit_run_id UUID NOT NULL REFERENCES %I(id) ON DELETE CASCADE,
            check_key TEXT NOT NULL,
            check_label TEXT NOT NULL,
            category TEXT NOT NULL CHECK (category IN (''identifier'', ''party'', ''tax'', ''quantity'', ''rate'', ''weight'', ''date'', ''spec'', ''logistic'', ''calculation'', ''cross_doc'')),
            comparison_mode TEXT NOT NULL CHECK (comparison_mode IN (''strict'', ''fuzzy'', ''tolerance'', ''range'', ''formula'', ''presence'')),
            values_by_doc JSONB NOT NULL DEFAULT ''{}''::jsonb,
            expected_rule JSONB NOT NULL DEFAULT ''{}''::jsonb,
            status TEXT NOT NULL CHECK (status IN (''match'', ''partial_match'', ''mismatch'', ''critical'', ''missing'')),
            variance_value TEXT DEFAULT '''',
            variance_explanation TEXT DEFAULT '''',
            ai_suggested_correction JSONB NOT NULL DEFAULT ''{}''::jsonb,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )', t_checks, p_org_id, t_runs);

    -- 7d. org_<slug>_audit_exceptions
    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            organisation_id UUID NOT NULL DEFAULT %L::uuid,
            legal_entity_id UUID NOT NULL,
            stock_book_id UUID NOT NULL,
            audit_run_id UUID NOT NULL REFERENCES %I(id) ON DELETE CASCADE,
            document_id UUID REFERENCES %I(id) ON DELETE SET NULL,
            exception_type TEXT NOT NULL CHECK (exception_type IN (
                ''duplicate_traceability_key'', ''duplicate_extracted_key'', ''unknown_vendor'', ''out_of_range_rate'',
                ''low_ocr_confidence'', ''over_invoicing'', ''missing_reference'',
                ''gst_mismatch'', ''location_unapproved'', ''missing_document'', ''other''
            )),
            severity TEXT NOT NULL CHECK (severity IN (''warning'', ''mismatch'', ''critical'')),
            title TEXT NOT NULL,
            description TEXT DEFAULT '''',
            ai_suggested_action JSONB NOT NULL DEFAULT ''{}''::jsonb,
            resolution_status TEXT NOT NULL DEFAULT ''open'' CHECK (resolution_status IN (''open'', ''acknowledged'', ''corrected'', ''dismissed'')),
            resolved_by TEXT DEFAULT '''',
            resolution_note TEXT DEFAULT '''',
            resolved_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )', t_exceptions, p_org_id, t_runs, t_docs);

    -- 7e. org_<slug>_audit_approvals (APPEND-ONLY decisions & audit event log)
    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            organisation_id UUID NOT NULL DEFAULT %L::uuid,
            legal_entity_id UUID NOT NULL,
            stock_book_id UUID NOT NULL,
            audit_run_id UUID NOT NULL REFERENCES %I(id) ON DELETE CASCADE,
            document_id UUID REFERENCES %I(id) ON DELETE SET NULL,
            event_type TEXT NOT NULL CHECK (event_type IN (
                ''audit_created'', ''ocr_extracted'', ''manual_entered'', ''correction_proposed'',
                ''correction_applied'', ''approval_l1'', ''approval_l2'', ''approval_l3'',
                ''batch_approved'', ''rejected'', ''p4_handed_off'', ''quota_held''
            )),
            decision TEXT NOT NULL DEFAULT ''info'' CHECK (decision IN (''approve'', ''reject'', ''request_correction'', ''info'')),
            approval_level INT NOT NULL DEFAULT 1,
            risk_tier TEXT NOT NULL DEFAULT ''low'' CHECK (risk_tier IN (''low'', ''medium'', ''high'')),
            reviewer_note TEXT DEFAULT '''',
            comments TEXT DEFAULT '''',
            actor_id TEXT DEFAULT '''',
            actor_name TEXT DEFAULT '''',
            actor_role TEXT DEFAULT '''',
            payload JSONB NOT NULL DEFAULT ''{}''::jsonb,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )', t_approvals, p_org_id, t_runs, t_docs);

    -- 7f. org_<slug>_audit_gst (Enterprise GST Reconciliation)
    EXECUTE format('
        CREATE TABLE IF NOT EXISTS %I (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            organisation_id UUID NOT NULL DEFAULT %L::uuid,
            legal_entity_id UUID NOT NULL,
            audit_run_id UUID REFERENCES %I(id) ON DELETE SET NULL,
            return_type TEXT NOT NULL CHECK (return_type IN (''GSTR-2B'', ''GSTR-1'')),
            filing_period TEXT NOT NULL,
            source_method TEXT NOT NULL CHECK (source_method IN (''direct_pull'', ''monthly_upload'')),
            counterparty_gstin TEXT NOT NULL DEFAULT '''',
            invoice_number TEXT NOT NULL DEFAULT '''',
            invoice_date DATE,
            taxable_value NUMERIC,
            tax_amount NUMERIC,
            total_value NUMERIC,
            recon_status TEXT NOT NULL CHECK (recon_status IN (''matched'', ''different'', ''missing'')),
            discrepancies JSONB NOT NULL DEFAULT ''[]''::jsonb,
            raw_record JSONB NOT NULL DEFAULT ''{}''::jsonb,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )', t_gst, p_org_id, t_runs);

    -- Helpful indexes for fast per-org filtering
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (audit_type, overall_status, created_at DESC)', v_slug || '_audit_runs_status_idx', t_runs);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (reference_key)', v_slug || '_audit_runs_refkey_idx', t_runs);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (audit_run_id, doc_type)', v_slug || '_audit_docs_run_idx', t_docs);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (doc_number) WHERE doc_number <> ''''', v_slug || '_audit_docs_docnum_idx', t_docs);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (traceability_key) WHERE traceability_key <> ''''', v_slug || '_audit_docs_trace_idx', t_docs);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (audit_run_id, status)', v_slug || '_audit_checks_run_idx', t_checks);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (resolution_status, severity, created_at DESC)', v_slug || '_audit_exc_status_idx', t_exceptions);
    EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON %I (audit_run_id, created_at ASC)', v_slug || '_audit_appr_run_idx', t_approvals);

    -- Enable RLS & restrict per-org P3 tables to service_role (removes Supabase Unrestricted banner)
    FOREACH v_tbl IN ARRAY ARRAY[t_runs, t_docs, t_checks, t_exceptions, t_approvals, t_gst]
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', v_tbl);
        EXECUTE format('REVOKE ALL ON TABLE %I FROM PUBLIC, anon, authenticated', v_tbl);
        EXECUTE format('GRANT ALL ON TABLE %I TO service_role', v_tbl);
    END LOOP;

    NOTIFY pgrst, 'reload schema';

    RETURN jsonb_build_object(
        'success', true,
        'org_id', p_org_id,
        'org_slug', v_slug,
        'legal_entity_id', v_entity_id,
        'stock_book_id', v_book_id,
        'tables', v_audit_tables
    );
END;
$$;

-- 8. Dynamic Column Expansion for Per-Org P3 Tables (mirrors ensure_org_columns)
CREATE OR REPLACE FUNCTION public.ensure_org_audit_columns(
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
    IF p_table_name !~ '^org_[a-z0-9_]{2,32}_audit_(runs|documents)$' THEN
        RAISE EXCEPTION 'Invalid target P3 table name: %', p_table_name;
    END IF;

    FOR v_col IN SELECT * FROM jsonb_array_elements(p_columns)
    LOOP
        v_col_name := lower(regexp_replace(trim(v_col.value->>'name'), '[^a-zA-Z0-9_]+', '_', 'g'));
        v_col_type := upper(trim(COALESCE(v_col.value->>'type', 'TEXT')));

        IF v_col_name !~ '^col_[a-z0-9_]{1,46}$' THEN
            v_col_name := 'col_' || regexp_replace(v_col_name, '^_+', '', 'g');
        END IF;

        IF v_col_name !~ '^col_[a-z0-9_]{1,46}$' THEN
            CONTINUE;
        END IF;

        IF v_col_type NOT IN ('TEXT', 'NUMERIC', 'INT', 'BOOLEAN', 'DATE') THEN
            v_col_type := 'TEXT';
        END IF;

        EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS %I %s', p_table_name, v_col_name, v_col_type);
        v_added := array_append(v_added, v_col_name);
    END LOOP;

    NOTIFY pgrst, 'reload schema';

    RETURN jsonb_build_object('success', true, 'table', p_table_name, 'columns_ensured', v_added);
END;
$$;

-- 9. Atomic Document-Page Metering Helper (500 Growth / 5000 Enterprise + top-up packs)
CREATE OR REPLACE FUNCTION public.consume_audit_page_credits(
    p_org_id UUID,
    p_pages INT,
    p_plan_tier TEXT DEFAULT 'growth',
    p_product_code TEXT DEFAULT 'P3',
    p_run_id UUID DEFAULT NULL,
    p_doc_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_period TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM');
    v_pool_limit INT;
    v_pool_used INT := 0;
    v_topup_remaining INT := 0;
    v_total_remaining INT := 0;
    v_usage_pct NUMERIC(5,2) := 0;
BEGIN
    IF p_pages IS NULL OR p_pages < 0 THEN
        RAISE EXCEPTION 'Page count must be non-negative';
    END IF;

    v_pool_limit := CASE lower(COALESCE(p_plan_tier, 'growth'))
        WHEN 'enterprise' THEN 5000
        WHEN 'growth' THEN 500
        ELSE 0
    END;

    IF v_pool_limit = 0 THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'reason', 'plan_not_eligible',
            'pool_limit', 0,
            'remaining', 0
        );
    END IF;

    -- Serialize per-org quota check in this transaction
    PERFORM pg_advisory_xact_lock(hashtext(p_org_id::text || ':audit_pages'));

    SELECT COALESCE(SUM(CASE WHEN entry_type = 'page_consumption' AND is_topup = false THEN -pages_delta ELSE 0 END), 0)
    INTO v_pool_used
    FROM public.audit_usage_ledger
    WHERE organisation_id = p_org_id AND billing_period = v_period;

    SELECT COALESCE(SUM(pages_delta), 0)
    INTO v_topup_remaining
    FROM public.audit_usage_ledger
    WHERE organisation_id = p_org_id
      AND is_topup = true
      AND (expires_at IS NULL OR expires_at > NOW());

    v_total_remaining := GREATEST(v_pool_limit - v_pool_used, 0) + GREATEST(v_topup_remaining, 0);

    IF p_pages > v_total_remaining THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'reason', 'quota_exceeded',
            'billing_period', v_period,
            'pool_limit', v_pool_limit,
            'pool_used', v_pool_used,
            'topup_remaining', GREATEST(v_topup_remaining, 0),
            'remaining', v_total_remaining
        );
    END IF;

    IF p_pages > 0 THEN
        DECLARE
            v_from_pool INT := LEAST(p_pages, GREATEST(v_pool_limit - v_pool_used, 0));
            v_from_topup INT := p_pages - v_from_pool;
        BEGIN
            IF v_from_pool > 0 THEN
                INSERT INTO public.audit_usage_ledger (
                    organisation_id, product_code, entry_type, billing_period, pages_delta, pool_limit, is_topup, reference_run_id, reference_doc_id
                ) VALUES (
                    p_org_id, p_product_code, 'page_consumption', v_period, -v_from_pool, v_pool_limit, false, p_run_id, p_doc_id
                );
            END IF;

            IF v_from_topup > 0 THEN
                INSERT INTO public.audit_usage_ledger (
                    organisation_id, product_code, entry_type, billing_period, pages_delta, pool_limit, is_topup, reference_run_id, reference_doc_id
                ) VALUES (
                    p_org_id, p_product_code, 'page_consumption', v_period, -v_from_topup, v_pool_limit, true, p_run_id, p_doc_id
                );
            END IF;
        END;
    END IF;

    v_pool_used := v_pool_used + LEAST(p_pages, GREATEST(v_pool_limit - v_pool_used, 0));
    v_usage_pct := ROUND((v_pool_used::numeric / v_pool_limit::numeric) * 100, 2);

    RETURN jsonb_build_object(
        'allowed', true,
        'billing_period', v_period,
        'pool_limit', v_pool_limit,
        'pool_used', v_pool_used,
        'remaining', v_total_remaining - p_pages,
        'usage_pct', v_usage_pct,
        'alert_80_pct', v_usage_pct >= 80
    );
END;
$$;

-- 10. Security Lockdown on all shared audit_* and existing org_*_audit_* tables & RPCs
DO $$
DECLARE
    t RECORD;
BEGIN
    FOR t IN
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public'
          AND (tablename LIKE 'audit\_%' OR tablename ~ '^org_[a-z0-9_]+_audit_(runs|documents|checks|exceptions|approvals|gst)$')
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t.tablename);
        EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t.tablename);
    END LOOP;
END $$;

REVOKE EXECUTE ON FUNCTION public.provision_org_audit_tables(TEXT, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provision_org_audit_tables(TEXT, UUID, TEXT, TEXT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.ensure_org_audit_columns(TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_org_audit_columns(TEXT, JSONB) TO service_role;

REVOKE EXECUTE ON FUNCTION public.consume_audit_page_credits(UUID, INT, TEXT, TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_audit_page_credits(UUID, INT, TEXT, TEXT, UUID, UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
