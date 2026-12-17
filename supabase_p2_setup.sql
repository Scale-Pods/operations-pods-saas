-- ============================================================================
-- P2 - Workflow prep (small, safe, re-runnable)
-- Run AFTER supabase_p2_complete.sql.
-- No new tables. One pair of new columns. Everything else is rules and indexes.
-- Unique rules are skipped with a NOTICE if existing data would violate them.
-- ============================================================================


-- 1. SLA alerts fire once (scheduler checks these before notifying) -----------
ALTER TABLE public.cc_tickets
  ADD COLUMN IF NOT EXISTS sla_warning_sent_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sla_breach_notified_at TIMESTAMPTZ;


-- 2. Channel accounts: n8n must resolve the organisation from the receiving
--    address / WhatsApp phone-number id, so each must belong to ONE active org.
--    (Existing index is per-organisation only, so it cannot guarantee this.)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.cc_channel_accounts
    WHERE is_active AND provider_account_id IS NOT NULL
    GROUP BY channel, provider_account_id HAVING COUNT(*) > 1
  ) THEN
    RAISE NOTICE 'SKIPPED uq_cc_channel_provider_global: duplicate active (channel, provider_account_id) rows exist.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_cc_channel_provider_global
      ON public.cc_channel_accounts (channel, provider_account_id)
      WHERE is_active AND provider_account_id IS NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.cc_channel_accounts
    WHERE is_active AND channel = 'email' AND email_address IS NOT NULL
    GROUP BY lower(email_address) HAVING COUNT(*) > 1
  ) THEN
    RAISE NOTICE 'SKIPPED uq_cc_channel_email_global: duplicate active email addresses exist.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_cc_channel_email_global
      ON public.cc_channel_accounts (lower(email_address))
      WHERE is_active AND channel = 'email' AND email_address IS NOT NULL;
  END IF;
END $$;


-- 3. Renewal reminders: one live reminder per contract + type + day ----------
--    (cancelled ones are ignored so a date can be re-scheduled)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.cc_renewal_reminders
    WHERE status <> 'cancelled'
    GROUP BY organisation_id, contract_id, reminder_type, ((scheduled_at AT TIME ZONE 'UTC')::date)
    HAVING COUNT(*) > 1
  ) THEN
    RAISE NOTICE 'SKIPPED uq_cc_reminders_unique: duplicate reminders exist. Remove duplicates and re-run.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_cc_reminders_unique
      ON public.cc_renewal_reminders
         (organisation_id, contract_id, reminder_type, ((scheduled_at AT TIME ZONE 'UTC')::date))
      WHERE status <> 'cancelled';
  END IF;
END $$;


-- 4. Indexes for the lookups n8n and the screens run constantly ---------------
CREATE INDEX IF NOT EXISTS idx_cc_customers_email_lower
  ON public.cc_customers (organisation_id, lower(email));
CREATE INDEX IF NOT EXISTS idx_cc_customers_phone
  ON public.cc_customers (organisation_id, phone);
CREATE INDEX IF NOT EXISTS idx_cc_notifications_recipient_unread
  ON public.cc_notifications (recipient_member_id, is_read, created_at DESC);


-- 5. One membership per organisation + login (useful once sign-in is added) ---
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.cc_organisation_members
    WHERE user_id IS NOT NULL
    GROUP BY organisation_id, user_id HAVING COUNT(*) > 1
  ) THEN
    RAISE NOTICE 'SKIPPED uq_cc_org_members_org_user: duplicate (organisation_id, user_id) rows exist.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS uq_cc_org_members_org_user
      ON public.cc_organisation_members (organisation_id, user_id)
      WHERE user_id IS NOT NULL;
  END IF;
END $$;


-- 6. Ticket source: allow email/whatsapp tickets ----------------
--    (live rule only allows email / whatsapp). Other constraints (message
--    channel, delivery_status, message_type, direction, sender_type) already
--    cover what n8n writes and are intentionally left untouched.
DO $$
DECLARE c RECORD;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
           WHERE conrelid = 'public.cc_tickets'::regclass AND contype = 'c'
             AND pg_get_constraintdef(oid) ILIKE '%source_channel%'
  LOOP EXECUTE format('ALTER TABLE public.cc_tickets DROP CONSTRAINT %I', c.conname); END LOOP;

  ALTER TABLE public.cc_tickets ADD CONSTRAINT cc_tickets_source_channel_check
    CHECK (source_channel IN ('email','whatsapp')) NOT VALID;
END $$;


-- 7. Align SLA default timezone with organisations (Asia/Kolkata) -------------
ALTER TABLE public.cc_sla_policies ALTER COLUMN timezone SET DEFAULT 'Asia/Kolkata';


-- 8. OPTIONAL tidy-up: exact duplicate indexes (uncomment if you want) --------
-- DROP INDEX IF EXISTS public.idx_cc_org_members_organisation;   -- same as idx_cc_org_members_org_id
-- DROP INDEX IF EXISTS public.idx_cc_org_members_user_id;        -- same as idx_cc_org_members_user
-- DROP INDEX IF EXISTS public.cc_org_member_email_unique;        -- superseded by uq_cc_org_members_org_email


NOTIFY pgrst, 'reload schema';