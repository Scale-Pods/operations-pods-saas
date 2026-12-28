-- ============================================================================
-- Operations Pod SaaS - P3: Multi-Tenant WhatsApp Business Integration
-- (Meta Embedded Signup v4 + Cloud API + 24h Window & Delivery Tracking)
-- ============================================================================
-- Run once in the Supabase SQL Editor after supabase_p3_audit_setup.sql.
-- Safe to run multiple times (idempotent).
-- ============================================================================

-- 1. Per-Organization WhatsApp Integration Credentials & Metadata
CREATE TABLE IF NOT EXISTS public.audit_whatsapp_integrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    provider TEXT NOT NULL DEFAULT 'meta_embedded' CHECK (provider IN ('meta_embedded', 'meta_manual')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending', 'expired', 'revoked', 'disconnected')),
    waba_id TEXT NOT NULL DEFAULT '',
    phone_number_id TEXT NOT NULL DEFAULT '',
    phone_number TEXT NOT NULL DEFAULT '',
    verified_name TEXT NOT NULL DEFAULT '',
    business_id TEXT NOT NULL DEFAULT '',
    encrypted_access_token TEXT NOT NULL DEFAULT '',
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    connected_by TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organisation_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_audit_wa_integrations_org_status
    ON public.audit_whatsapp_integrations (organisation_id, status);

CREATE INDEX IF NOT EXISTS idx_audit_wa_integrations_waba
    ON public.audit_whatsapp_integrations (waba_id);

CREATE INDEX IF NOT EXISTS idx_audit_wa_integrations_phone_id
    ON public.audit_whatsapp_integrations (phone_number_id);

ALTER TABLE public.audit_whatsapp_integrations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.audit_whatsapp_integrations FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.audit_whatsapp_integrations TO service_role;

-- 2. Two-Way WhatsApp Message Log, Delivery Receipts & 24h Window Tracking
CREATE TABLE IF NOT EXISTS public.audit_whatsapp_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    audit_run_id UUID,
    party_name TEXT NOT NULL DEFAULT '',
    recipient_phone TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('outbound', 'inbound')),
    message_type TEXT NOT NULL DEFAULT 'template',
    template_name TEXT NOT NULL DEFAULT '',
    message_body TEXT NOT NULL DEFAULT '',
    delivery_state TEXT NOT NULL DEFAULT 'queued'
        CHECK (delivery_state IN ('queued', 'sent', 'accepted', 'delivered', 'read', 'received', 'failed')),
    error_detail TEXT NOT NULL DEFAULT '',
    provider_message_id TEXT NOT NULL DEFAULT '',
    reply_to_wamid TEXT NOT NULL DEFAULT '',
    phone_number_id TEXT NOT NULL DEFAULT '',
    fallback_used BOOLEAN NOT NULL DEFAULT false,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_wa_messages_window
    ON public.audit_whatsapp_messages (organisation_id, recipient_phone, direction, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_wa_messages_wamid
    ON public.audit_whatsapp_messages (provider_message_id);

CREATE INDEX IF NOT EXISTS idx_audit_wa_messages_run
    ON public.audit_whatsapp_messages (audit_run_id);

ALTER TABLE public.audit_whatsapp_messages ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.audit_whatsapp_messages FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.audit_whatsapp_messages TO service_role;
