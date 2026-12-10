-- Security lockdown: only the app server (secret / service_role key) can touch CRR data.
-- The browser no longer talks to Supabase directly, so the public key needs no access.
-- Run in the Supabase SQL Editor after supabase_provision_org_tables.sql and supabase_crr_upgrade.sql.
-- Safe to run more than once. No data is changed or removed.
--
-- If anything else (for example an n8n workflow) reads or writes these tables with the
-- public "anon" key, switch it to the secret key first or it will stop working.

DO $$
DECLARE
    t RECORD;
BEGIN
    FOR t IN
        SELECT tablename FROM pg_tables
        WHERE schemaname = 'public'
          AND (tablename LIKE 'crr\_%' OR tablename ~ '^org_[a-z0-9_]+_(orders|predictions|outreach|records)$')
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
        EXECUTE format('DROP POLICY IF EXISTS "Allow org access" ON public.%I', t.tablename);
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t.tablename);
        EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t.tablename);
    END LOOP;
END $$;

-- Functions that create tables or columns are server-only
DO $$
DECLARE
    f RECORD;
BEGIN
    FOR f IN
        SELECT p.oid::regprocedure AS signature
        FROM pg_proc p
        JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public'
          AND p.proname IN ('provision_org_tables', 'ensure_org_columns', 'ensure_org_records_table')
    LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.signature);
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.signature);
    END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
