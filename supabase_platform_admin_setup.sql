-- Operations Pod SaaS - Platform Admin Setup Reference SQL (UNAPPLIED)
-- Review and execute in the Supabase SQL Editor before enabling Platform Admin logins.
-- This script does NOT modify existing business-user tables or policies.

-- 1. Dedicated platform_admins table (separate from crr_organization_members)
CREATE TABLE IF NOT EXISTS public.platform_admins (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    full_name TEXT DEFAULT '',
    role TEXT NOT NULL DEFAULT 'platform_admin' CHECK (role IN ('super_admin', 'platform_admin', 'support_readonly')),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;

-- Only allow an authenticated user to read their own platform_admins row;
-- all management writes must happen via service_role on the backend.
DROP POLICY IF EXISTS "Platform admin can read own record" ON public.platform_admins;
CREATE POLICY "Platform admin can read own record"
    ON public.platform_admins
    FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id AND is_active = true);

-- 2. Optional persistent audit log table for Activity Logs page
CREATE TABLE IF NOT EXISTS public.platform_activity_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    actor_email TEXT DEFAULT '',
    action TEXT NOT NULL,
    target_type TEXT DEFAULT '',
    target_id TEXT DEFAULT '',
    organisation_id UUID REFERENCES public.crr_organizations(id) ON DELETE SET NULL,
    result TEXT NOT NULL DEFAULT 'success' CHECK (result IN ('success', 'failure', 'denied')),
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.platform_activity_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Only platform admins can read activity logs" ON public.platform_activity_logs;
CREATE POLICY "Only platform admins can read activity logs"
    ON public.platform_activity_logs
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.platform_admins pa
            WHERE pa.user_id = auth.uid() AND pa.is_active = true
        )
    );

-- 3. Example: Promote an existing Supabase Auth user to Platform Admin
-- Replace <AUTH_USER_UUID> and <ADMIN_EMAIL> with real values after creating the user in Supabase Auth:
-- INSERT INTO public.platform_admins (user_id, email, full_name, role, is_active)
-- VALUES ('<AUTH_USER_UUID>'::uuid, '<ADMIN_EMAIL>', 'Platform Administrator', 'super_admin', true)
-- ON CONFLICT (user_id) DO UPDATE SET is_active = true, role = EXCLUDED.role, updated_at = NOW();
