-- ============================================================================
-- Operations Pod SaaS - P3 Scalability, Quota Pre-Reservation & Concurrency Upgrade
-- ============================================================================
-- Safe to run multiple times (idempotent) on top of supabase_p3_audit_setup.sql.
-- Addresses:
--   1. Dedicated public.audit_alerts table (eliminates JSONB write races on audit_profiles.settings)
--   2. SQL quota aggregation (get_audit_quota_summary) + pre-OCR reserve/refund RPCs
--   3. Cross-instance Postgres serial reference key allocator (allocate_audit_reference_key)
--   4. SQL dashboard metrics aggregator (get_audit_dashboard_stats)
--   5. Lookup indexes on existing per-org audit runs & documents tables
-- ============================================================================

-- 1. Normalized Internal Alerts Table (replaces profile JSONB array overwrites)
CREATE TABLE IF NOT EXISTS public.audit_alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    legal_entity_id UUID REFERENCES public.audit_legal_entities(id) ON DELETE SET NULL,
    stock_book_id UUID REFERENCES public.audit_stock_books(id) ON DELETE SET NULL,
    audit_run_id UUID,
    alert_type TEXT NOT NULL DEFAULT 'exception',
    severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
    title TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '',
    read BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS audit_alerts_org_created_idx
    ON public.audit_alerts (organisation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS audit_alerts_org_unread_idx
    ON public.audit_alerts (organisation_id, read, created_at DESC);

-- Helpful index on ledger for org/period/topup lookups
CREATE INDEX IF NOT EXISTS audit_usage_ledger_org_period_idx
    ON public.audit_usage_ledger (organisation_id, billing_period, entry_type, is_topup);

-- 2. SQL Quota Summary Aggregator (avoids loading all ledger rows into Node)
CREATE OR REPLACE FUNCTION public.get_audit_quota_summary(
    p_org_id UUID,
    p_plan_tier TEXT DEFAULT 'growth'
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
    v_next_expiry TIMESTAMPTZ;
    v_remaining INT := 0;
    v_usage_pct NUMERIC(5,2) := 0;
BEGIN
    v_pool_limit := CASE lower(COALESCE(p_plan_tier, 'growth'))
        WHEN 'enterprise' THEN 5000
        WHEN 'growth' THEN 500
        ELSE 0
    END;

    IF v_pool_limit = 0 THEN
        RETURN jsonb_build_object(
            'billing_period', v_period,
            'pool_limit', 0,
            'pool_used', 0,
            'topup_remaining', 0,
            'next_topup_expiry', NULL,
            'remaining', 0,
            'usage_pct', 0,
            'alert_80_pct', false
        );
    END IF;

    SELECT GREATEST(COALESCE(SUM(
        CASE WHEN entry_type IN ('page_consumption', 'adjustment') AND is_topup = false THEN -pages_delta ELSE 0 END
    ), 0), 0)
    INTO v_pool_used
    FROM public.audit_usage_ledger
    WHERE organisation_id = p_org_id AND billing_period = v_period;

    SELECT
        GREATEST(COALESCE(SUM(pages_delta), 0), 0),
        MIN(expires_at) FILTER (WHERE expires_at IS NOT NULL)
    INTO v_topup_remaining, v_next_expiry
    FROM public.audit_usage_ledger
    WHERE organisation_id = p_org_id
      AND is_topup = true
      AND (expires_at IS NULL OR expires_at > NOW());

    v_remaining := GREATEST(v_pool_limit - v_pool_used, 0) + v_topup_remaining;
    v_usage_pct := ROUND((v_pool_used::numeric / v_pool_limit::numeric) * 100, 2);

    RETURN jsonb_build_object(
        'billing_period', v_period,
        'pool_limit', v_pool_limit,
        'pool_used', v_pool_used,
        'topup_remaining', v_topup_remaining,
        'next_topup_expiry', CASE WHEN v_topup_remaining > 0 THEN v_next_expiry ELSE NULL END,
        'remaining', v_remaining,
        'usage_pct', v_usage_pct,
        'alert_80_pct', v_usage_pct >= 80
    );
END;
$$;

-- 3. Update consume_audit_page_credits & add reserve/refund helpers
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
    v_from_pool INT := 0;
    v_from_topup INT := 0;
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

    PERFORM pg_advisory_xact_lock(hashtext(p_org_id::text || ':audit_pages'));

    SELECT GREATEST(COALESCE(SUM(
        CASE WHEN entry_type IN ('page_consumption', 'adjustment') AND is_topup = false THEN -pages_delta ELSE 0 END
    ), 0), 0)
    INTO v_pool_used
    FROM public.audit_usage_ledger
    WHERE organisation_id = p_org_id AND billing_period = v_period;

    SELECT GREATEST(COALESCE(SUM(pages_delta), 0), 0)
    INTO v_topup_remaining
    FROM public.audit_usage_ledger
    WHERE organisation_id = p_org_id
      AND is_topup = true
      AND (expires_at IS NULL OR expires_at > NOW());

    v_total_remaining := GREATEST(v_pool_limit - v_pool_used, 0) + v_topup_remaining;

    IF p_pages > v_total_remaining THEN
        RETURN jsonb_build_object(
            'allowed', false,
            'reason', 'quota_exceeded',
            'billing_period', v_period,
            'pool_limit', v_pool_limit,
            'pool_used', v_pool_used,
            'topup_remaining', v_topup_remaining,
            'remaining', v_total_remaining
        );
    END IF;

    IF p_pages > 0 THEN
        v_from_pool := LEAST(p_pages, GREATEST(v_pool_limit - v_pool_used, 0));
        v_from_topup := p_pages - v_from_pool;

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
    END IF;

    v_pool_used := v_pool_used + v_from_pool;
    v_usage_pct := ROUND((v_pool_used::numeric / v_pool_limit::numeric) * 100, 2);

    RETURN jsonb_build_object(
        'allowed', true,
        'billing_period', v_period,
        'pool_limit', v_pool_limit,
        'pool_used', v_pool_used,
        'topup_remaining', GREATEST(v_topup_remaining - v_from_topup, 0),
        'remaining', v_total_remaining - p_pages,
        'from_pool', v_from_pool,
        'from_topup', v_from_topup,
        'usage_pct', v_usage_pct,
        'alert_80_pct', v_usage_pct >= 80
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.reserve_audit_page_credits(
    p_org_id UUID,
    p_pages INT,
    p_plan_tier TEXT DEFAULT 'growth',
    p_product_code TEXT DEFAULT 'P3'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN public.consume_audit_page_credits(p_org_id, p_pages, p_plan_tier, p_product_code, NULL, NULL);
END;
$$;

CREATE OR REPLACE FUNCTION public.refund_audit_page_credits(
    p_org_id UUID,
    p_from_pool INT DEFAULT 0,
    p_from_topup INT DEFAULT 0,
    p_plan_tier TEXT DEFAULT 'growth',
    p_product_code TEXT DEFAULT 'P3',
    p_notes TEXT DEFAULT 'Refund unused/cancelled OCR reservation'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_period TEXT := to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM');
    v_pool_limit INT := CASE lower(COALESCE(p_plan_tier, 'growth')) WHEN 'enterprise' THEN 5000 WHEN 'growth' THEN 500 ELSE 0 END;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext(p_org_id::text || ':audit_pages'));

    IF COALESCE(p_from_pool, 0) > 0 THEN
        INSERT INTO public.audit_usage_ledger (
            organisation_id, product_code, entry_type, billing_period, pages_delta, pool_limit, is_topup, notes
        ) VALUES (
            p_org_id, p_product_code, 'adjustment', v_period, p_from_pool, v_pool_limit, false, p_notes
        );
    END IF;

    IF COALESCE(p_from_topup, 0) > 0 THEN
        INSERT INTO public.audit_usage_ledger (
            organisation_id, product_code, entry_type, billing_period, pages_delta, pool_limit, is_topup, expires_at, notes
        ) VALUES (
            p_org_id, p_product_code, 'adjustment', v_period, p_from_topup, v_pool_limit, true, NOW() + INTERVAL '365 days', p_notes
        );
    END IF;

    RETURN public.get_audit_quota_summary(p_org_id, p_plan_tier);
END;
$$;

-- 4. Cross-instance Postgres serial reference key allocator
CREATE OR REPLACE FUNCTION public.allocate_audit_reference_key(
    p_org_id UUID,
    p_runs_table TEXT,
    p_audit_type TEXT DEFAULT 'purchase',
    p_explicit_ref TEXT DEFAULT ''
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_prefix TEXT := CASE WHEN lower(COALESCE(p_audit_type, 'purchase')) = 'sales' THEN 'SALES' ELSE 'PUR' END;
    v_explicit TEXT := trim(COALESCE(p_explicit_ref, ''));
    v_max_serial INT := 0;
    v_next_serial INT := 1;
    v_candidate TEXT;
    v_exists BOOLEAN := false;
    v_is_serial BOOLEAN := false;
BEGIN
    IF p_runs_table !~ '^org_[a-z0-9_]{2,32}_audit_runs$' THEN
        RAISE EXCEPTION 'Invalid audit runs table: %', p_runs_table;
    END IF;

    PERFORM pg_advisory_xact_lock(hashtext(p_org_id::text || ':ref:' || v_prefix));

    v_is_serial := v_explicit ~* ('^' || v_prefix || '-\d+$');
    IF v_explicit <> '' AND NOT v_is_serial THEN
        RETURN v_explicit;
    END IF;

    IF v_explicit <> '' AND v_is_serial THEN
        EXECUTE format(
            'SELECT EXISTS(SELECT 1 FROM public.%I WHERE organisation_id = $1 AND upper(reference_key) = upper($2))',
            p_runs_table
        ) INTO v_exists USING p_org_id, v_explicit;
        IF NOT v_exists THEN
            RETURN v_explicit;
        END IF;
    END IF;

    EXECUTE format(
        'SELECT COALESCE(MAX((substring(reference_key FROM $2))::int), 0) FROM public.%I WHERE organisation_id = $1 AND reference_key ~* $3',
        p_runs_table
    ) INTO v_max_serial USING p_org_id, ('^' || v_prefix || '-(\d+)$'), ('^' || v_prefix || '-\d+$');

    v_next_serial := v_max_serial + 1;
    LOOP
        v_candidate := v_prefix || '-' || lpad(v_next_serial::text, 2, '0');
        EXECUTE format(
            'SELECT EXISTS(SELECT 1 FROM public.%I WHERE organisation_id = $1 AND upper(reference_key) = upper($2))',
            p_runs_table
        ) INTO v_exists USING p_org_id, v_candidate;
        EXIT WHEN NOT v_exists;
        v_next_serial := v_next_serial + 1;
    END LOOP;

    RETURN v_candidate;
END;
$$;

-- 5. Fast SQL Dashboard Metrics Aggregator
CREATE OR REPLACE FUNCTION public.get_audit_dashboard_stats(
    p_org_id UUID,
    p_runs_table TEXT,
    p_exceptions_table TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_total INT := 0;
    v_passed INT := 0;
    v_issues INT := 0;
    v_critical INT := 0;
    v_held INT := 0;
    v_pending INT := 0;
    v_open_exc INT := 0;
BEGIN
    IF p_runs_table !~ '^org_[a-z0-9_]{2,32}_audit_runs$' OR p_exceptions_table !~ '^org_[a-z0-9_]{2,32}_audit_exceptions$' THEN
        RAISE EXCEPTION 'Invalid audit table names';
    END IF;

    EXECUTE format('
        SELECT
            COUNT(*)::int,
            COUNT(*) FILTER (WHERE overall_status = ''match'')::int,
            COUNT(*) FILTER (WHERE overall_status IN (''partial_match'', ''mismatch''))::int,
            COUNT(*) FILTER (WHERE overall_status = ''critical'')::int,
            COUNT(*) FILTER (WHERE overall_status = ''held_quota'')::int,
            COUNT(*) FILTER (WHERE approval_status NOT IN (''approved'', ''rejected''))::int
        FROM public.%I WHERE organisation_id = $1', p_runs_table)
    INTO v_total, v_passed, v_issues, v_critical, v_held, v_pending
    USING p_org_id;

    EXECUTE format('
        SELECT COUNT(*) FILTER (WHERE resolution_status = ''open'')::int
        FROM public.%I WHERE organisation_id = $1', p_exceptions_table)
    INTO v_open_exc
    USING p_org_id;

    RETURN jsonb_build_object(
        'total_audits', COALESCE(v_total, 0),
        'passed_audits', COALESCE(v_passed, 0),
        'issues_audits', COALESCE(v_issues, 0),
        'critical_audits', COALESCE(v_critical, 0),
        'held_quota_audits', COALESCE(v_held, 0),
        'pending_approvals', COALESCE(v_pending, 0),
        'open_exceptions', COALESCE(v_open_exc, 0)
    );
END;
$$;

-- 6. Add lookup indexes on existing per-org audit tables
DO $$
DECLARE
    t RECORD;
BEGIN
    FOR t IN
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public'
          AND tablename ~ '^org_[a-z0-9_]+_audit_documents$'
    LOOP
        EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (doc_number) WHERE doc_number <> ''''', t.tablename || '_docnum_idx', t.tablename);
    END LOOP;

    FOR t IN
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public'
          AND tablename ~ '^org_[a-z0-9_]+_audit_runs$'
    LOOP
        EXECUTE format('CREATE INDEX IF NOT EXISTS %I ON public.%I (reference_key)', t.tablename || '_refkey_idx', t.tablename);
    END LOOP;
END $$;

-- 7. Security lockdown on new table & RPCs
ALTER TABLE public.audit_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.audit_alerts FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.audit_alerts TO service_role;

REVOKE EXECUTE ON FUNCTION public.get_audit_quota_summary(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_audit_quota_summary(UUID, TEXT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.consume_audit_page_credits(UUID, INT, TEXT, TEXT, UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_audit_page_credits(UUID, INT, TEXT, TEXT, UUID, UUID) TO service_role;

REVOKE EXECUTE ON FUNCTION public.reserve_audit_page_credits(UUID, INT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_audit_page_credits(UUID, INT, TEXT, TEXT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.refund_audit_page_credits(UUID, INT, INT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refund_audit_page_credits(UUID, INT, INT, TEXT, TEXT, TEXT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.allocate_audit_reference_key(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.allocate_audit_reference_key(UUID, TEXT, TEXT, TEXT) TO service_role;

REVOKE EXECUTE ON FUNCTION public.get_audit_dashboard_stats(UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_audit_dashboard_stats(UUID, TEXT, TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
