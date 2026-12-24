-- ============================================================================
-- P2 - Complete Facebook Messenger Integration Upgrade
-- Extends cc_meta_connections, cc_customers, cc_tickets, cc_ticket_messages.
-- No foreign keys to CRR tables.
-- ============================================================================

-- 1. Extend cc_meta_connections with webhook subscription & token lifecycle fields
ALTER TABLE public.cc_meta_connections
  ADD COLUMN IF NOT EXISTS webhook_subscribed BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS webhook_subscribed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS webhook_subscription_error TEXT,
  ADD COLUMN IF NOT EXISTS last_connected_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS token_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS granted_scopes TEXT[] NOT NULL DEFAULT '{}';

-- Update connection_status check constraint to support pending_subscription & reauth_required
ALTER TABLE public.cc_meta_connections
  DROP CONSTRAINT IF EXISTS cc_meta_connections_connection_status_check;

ALTER TABLE public.cc_meta_connections
  ADD CONSTRAINT cc_meta_connections_connection_status_check
  CHECK (connection_status IN ('connected', 'disconnected', 'error', 'reauth_required', 'pending_subscription'));

-- Ensure a Facebook Page ID cannot be connected to multiple organisations simultaneously
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'uq_cc_meta_connections_page_id'
  ) THEN
    ALTER TABLE public.cc_meta_connections
      ADD CONSTRAINT uq_cc_meta_connections_page_id UNIQUE (page_id);
  END IF;
END $$;

-- 2. Extend cc_customers with Messenger PSID
ALTER TABLE public.cc_customers
  ADD COLUMN IF NOT EXISTS messenger_psid TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_cc_customers_org_messenger_psid
  ON public.cc_customers (organisation_id, messenger_psid)
  WHERE messenger_psid IS NOT NULL;

-- 3. Extend cc_ticket_messages with provider_message_id for webhook deduplication
ALTER TABLE public.cc_ticket_messages
  ADD COLUMN IF NOT EXISTS provider_message_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_cc_ticket_messages_dedup
  ON public.cc_ticket_messages (organisation_id, channel, provider_message_id)
  WHERE provider_message_id IS NOT NULL;

-- 4. Allow 'messenger' in cc_tickets.source_channel and cc_ticket_messages.channel if constrained
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cc_tickets_source_channel_check'
  ) THEN
    ALTER TABLE public.cc_tickets DROP CONSTRAINT cc_tickets_source_channel_check;
    ALTER TABLE public.cc_tickets
      ADD CONSTRAINT cc_tickets_source_channel_check
      CHECK (source_channel IN ('email', 'whatsapp', 'messenger'));
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'cc_ticket_messages_channel_check'
  ) THEN
    ALTER TABLE public.cc_ticket_messages DROP CONSTRAINT cc_ticket_messages_channel_check;
    ALTER TABLE public.cc_ticket_messages
      ADD CONSTRAINT cc_ticket_messages_channel_check
      CHECK (channel IN ('email', 'whatsapp', 'messenger', 'internal'));
  END IF;
END $$;
