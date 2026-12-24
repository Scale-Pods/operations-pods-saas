-- ============================================================================
-- P2 - Meta (Facebook Messenger) Channel Integration
-- Creates cc_meta_connections and cc_meta_oauth_states.
-- No foreign keys to CRR tables.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.cc_meta_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id UUID NOT NULL REFERENCES public.cc_organisations(id) ON DELETE CASCADE,
  page_id TEXT NOT NULL,
  page_name TEXT NOT NULL,
  encrypted_page_access_token TEXT NOT NULL,
  connection_status TEXT NOT NULL DEFAULT 'connected'
    CHECK (connection_status IN ('connected', 'disconnected', 'error')),
  connected_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_cc_meta_connections_org UNIQUE (organisation_id)
);

CREATE INDEX IF NOT EXISTS idx_cc_meta_connections_org
  ON public.cc_meta_connections (organisation_id);

CREATE INDEX IF NOT EXISTS idx_cc_meta_connections_page
  ON public.cc_meta_connections (page_id);

ALTER TABLE public.cc_meta_connections ENABLE ROW LEVEL SECURITY;

-- Stores short-lived OAuth state and encrypted user token during the OAuth flow.
-- Works across both local dev and serverless deployments.
CREATE TABLE IF NOT EXISTS public.cc_meta_oauth_states (
  state TEXT PRIMARY KEY,
  user_id UUID NOT NULL,
  organisation_id UUID NOT NULL REFERENCES public.cc_organisations(id) ON DELETE CASCADE,
  encrypted_user_access_token TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cc_meta_oauth_states_expires
  ON public.cc_meta_oauth_states (expires_at);

ALTER TABLE public.cc_meta_oauth_states ENABLE ROW LEVEL SECURITY;
