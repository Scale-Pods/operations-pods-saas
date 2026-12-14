-- ============================================================================
-- Operations Pod SaaS - P4: Inventory, Traceability & Stock Intelligence
-- ============================================================================
-- Run in the Supabase SQL Editor, after supabase_p3_audit_setup.sql. Safe to run again.
-- Works for any industry: each organisation chooses its units, tracking number
-- (batch, serial, heat, plate or none), expiry, certificates and extra fields.
--
-- The stock rules live here, in the database, so no screen or script can bypass them:
--   * a balance is only ever the sum of ledger rows; it cannot be typed or edited
--   * a ledger row can only be written for an approved entry, and is never changed
--   * lots are created only from approved P3 purchase audits, with the tracking number
--   * the one exception is opening stock, loaded before an organisation closes it for good
--   * a lot's identity never changes; stock never goes below zero
-- ============================================================================

-- The first version of P4 held stock in kg only. Replace it, but never when it holds data.
DO $$
DECLARE v_used BOOLEAN;
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'p4_lots' AND column_name = 'balance_kg') THEN
        SELECT EXISTS (SELECT 1 FROM public.p4_lots) OR EXISTS (SELECT 1 FROM public.p4_entries) INTO v_used;
        IF v_used THEN
            RAISE EXCEPTION 'The old P4 tables contain data, so they were left untouched. Export or clear them before upgrading.';
        END IF;
        DROP VIEW IF EXISTS public.p4_lot_view;
        DROP TABLE public.p4_events, public.p4_certificates, public.p4_ledger, public.p4_lots,
                   public.p4_entries, public.p4_items, public.p4_vendor_rules, public.p4_settings CASCADE;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.p4_settings (
    organisation_id UUID PRIMARY KEY REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    industry TEXT NOT NULL DEFAULT 'general',
    carrying_rate_pct NUMERIC NOT NULL DEFAULT 14 CHECK (carrying_rate_pct >= 0 AND carrying_rate_pct <= 100),
    qty_basis TEXT NOT NULL DEFAULT 'measured' CHECK (qty_basis IN ('measured', 'invoice', 'theoretical')),
    default_key_type TEXT NOT NULL DEFAULT 'batch' CHECK (default_key_type IN ('batch', 'serial', 'heat', 'plate', 'none')),
    default_unit TEXT NOT NULL DEFAULT 'pcs',
    expiry_mode TEXT NOT NULL DEFAULT 'optional' CHECK (expiry_mode IN ('off', 'optional', 'required')),
    expiry_alert_days INT NOT NULL DEFAULT 30,
    splitting BOOLEAN NOT NULL DEFAULT true,
    cert_types TEXT[] NOT NULL DEFAULT ARRAY['Quality certificate', 'Warranty'],
    custom_fields TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    absorb_waste_cost BOOLEAN NOT NULL DEFAULT true,
    ageing_days INT[] NOT NULL DEFAULT ARRAY[30, 60, 90, 180],
    lot_counter INT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- How each vendor's material is tracked, when it differs from the default
CREATE TABLE IF NOT EXISTS public.p4_vendor_rules (
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    vendor_key TEXT NOT NULL,
    vendor_name TEXT NOT NULL,
    key_type TEXT NOT NULL CHECK (key_type IN ('batch', 'serial', 'heat', 'plate', 'none')),
    PRIMARY KEY (organisation_id, vendor_key)
);

CREATE TABLE IF NOT EXISTS public.p4_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    sku_code TEXT NOT NULL,
    name TEXT NOT NULL,
    unit TEXT NOT NULL DEFAULT 'pcs',
    hsn TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organisation_id, sku_code)
);

-- Approval inbox: every stock movement starts here
CREATE TABLE IF NOT EXISTS public.p4_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    entry_type TEXT NOT NULL CHECK (entry_type IN ('receipt', 'dispatch', 'split', 'reversal')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'reversed')),
    title TEXT NOT NULL,
    source_type TEXT NOT NULL CHECK (source_type IN ('p3_run', 'tally', 'manual_upload', 'outward_slip', 'split', 'reversal')),
    source_ref TEXT NOT NULL DEFAULT '',
    source_document JSONB NOT NULL DEFAULT '{}'::jsonb,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    flags JSONB NOT NULL DEFAULT '[]'::jsonb,
    override_reason TEXT NOT NULL DEFAULT '',
    reverses_entry_id UUID REFERENCES public.p4_entries(id) ON DELETE CASCADE,
    created_by TEXT NOT NULL DEFAULT 'system',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_by TEXT NOT NULL DEFAULT '',
    decided_at TIMESTAMPTZ,
    decision_note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS p4_entries_inbox_idx ON public.p4_entries (organisation_id, status, created_at DESC);
-- One receipt per purchase audit and one dispatch per invoice number
CREATE UNIQUE INDEX IF NOT EXISTS p4_entries_source_uidx ON public.p4_entries (organisation_id, entry_type, source_ref)
    WHERE entry_type IN ('receipt', 'dispatch') AND status IN ('pending', 'approved') AND source_ref <> '';
CREATE UNIQUE INDEX IF NOT EXISTS p4_entries_reversal_uidx ON public.p4_entries (reverses_entry_id)
    WHERE status IN ('pending', 'approved') AND reverses_entry_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.p4_lots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    lot_no TEXT NOT NULL,
    item_id UUID NOT NULL REFERENCES public.p4_items(id) ON DELETE CASCADE,
    parent_lot_id UUID REFERENCES public.p4_lots(id) ON DELETE CASCADE,
    vendor_name TEXT NOT NULL DEFAULT '',
    key_type TEXT NOT NULL CHECK (key_type IN ('batch', 'serial', 'heat', 'plate', 'none')),
    tracking_no TEXT NOT NULL DEFAULT '',
    sub_no TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL,
    attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
    expiry_date DATE,
    invoice_qty NUMERIC,
    theoretical_qty NUMERIC,
    measured_qty NUMERIC,
    initial_qty NUMERIC NOT NULL CHECK (initial_qty > 0),
    unit_cost NUMERIC NOT NULL DEFAULT 0,
    purchase_value NUMERIC NOT NULL DEFAULT 0,
    charges_value NUMERIC NOT NULL DEFAULT 0,
    balance_qty NUMERIC NOT NULL DEFAULT 0,
    balance_pieces NUMERIC NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'hold', 'reserved', 'sold')),
    status_note TEXT NOT NULL DEFAULT '',
    received_date DATE NOT NULL DEFAULT CURRENT_DATE,
    source_type TEXT NOT NULL DEFAULT '',
    source_ref TEXT NOT NULL DEFAULT '',
    source_entry_id UUID REFERENCES public.p4_entries(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organisation_id, lot_no)
);
CREATE INDEX IF NOT EXISTS p4_lots_stock_idx ON public.p4_lots (organisation_id, status, received_date);
CREATE INDEX IF NOT EXISTS p4_lots_item_idx ON public.p4_lots (organisation_id, item_id);
CREATE INDEX IF NOT EXISTS p4_lots_tracking_idx ON public.p4_lots (organisation_id, tracking_no);
CREATE INDEX IF NOT EXISTS p4_lots_sub_idx ON public.p4_lots (organisation_id, sub_no);
CREATE INDEX IF NOT EXISTS p4_lots_parent_idx ON public.p4_lots (parent_lot_id);

CREATE TABLE IF NOT EXISTS public.p4_ledger (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    lot_id UUID NOT NULL REFERENCES public.p4_lots(id) ON DELETE CASCADE,
    entry_id UUID NOT NULL REFERENCES public.p4_entries(id) ON DELETE CASCADE,
    movement TEXT NOT NULL CHECK (movement IN ('receipt', 'dispatch', 'split_out', 'split_in', 'waste', 'reversal')),
    qty NUMERIC NOT NULL,
    unit TEXT NOT NULL,
    pieces NUMERIC NOT NULL DEFAULT 0,
    unit_cost NUMERIC NOT NULL DEFAULT 0,
    source_type TEXT NOT NULL,
    source_ref TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT 'system',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS p4_ledger_lot_idx ON public.p4_ledger (lot_id, id);
CREATE INDEX IF NOT EXISTS p4_ledger_entry_idx ON public.p4_ledger (entry_id);
CREATE INDEX IF NOT EXISTS p4_ledger_org_idx ON public.p4_ledger (organisation_id, id DESC);

CREATE TABLE IF NOT EXISTS public.p4_certificates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    lot_id UUID NOT NULL REFERENCES public.p4_lots(id) ON DELETE CASCADE,
    cert_type TEXT NOT NULL CHECK (length(cert_type) BETWEEN 1 AND 60),
    file_name TEXT NOT NULL,
    storage_path TEXT NOT NULL,
    uploaded_by TEXT NOT NULL DEFAULT 'user',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS p4_certificates_lot_idx ON public.p4_certificates (lot_id);

CREATE TABLE IF NOT EXISTS public.p4_events (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    organisation_id UUID NOT NULL REFERENCES public.crr_organizations(id) ON DELETE CASCADE,
    lot_id UUID REFERENCES public.p4_lots(id) ON DELETE CASCADE,
    entry_id UUID REFERENCES public.p4_entries(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    actor TEXT NOT NULL DEFAULT 'system',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS p4_events_lot_idx ON public.p4_events (lot_id, id);

-- ---------------------------------------------------------------- opening stock (also upgrades earlier installs)

ALTER TABLE public.p4_settings ADD COLUMN IF NOT EXISTS opening_closed_at TIMESTAMPTZ;
ALTER TABLE public.p4_entries DROP CONSTRAINT IF EXISTS p4_entries_entry_type_check;
ALTER TABLE public.p4_entries ADD CONSTRAINT p4_entries_entry_type_check
    CHECK (entry_type IN ('receipt', 'opening', 'dispatch', 'split', 'reversal'));
ALTER TABLE public.p4_entries DROP CONSTRAINT IF EXISTS p4_entries_source_type_check;
ALTER TABLE public.p4_entries ADD CONSTRAINT p4_entries_source_type_check
    CHECK (source_type IN ('p3_run', 'opening', 'tally', 'manual_upload', 'outward_slip', 'split', 'reversal'));
ALTER TABLE public.p4_ledger DROP CONSTRAINT IF EXISTS p4_ledger_movement_check;
ALTER TABLE public.p4_ledger ADD CONSTRAINT p4_ledger_movement_check
    CHECK (movement IN ('receipt', 'opening', 'dispatch', 'split_out', 'split_in', 'waste', 'reversal'));
-- The same opening file cannot be loaded twice
CREATE UNIQUE INDEX IF NOT EXISTS p4_entries_opening_uidx ON public.p4_entries (organisation_id, source_ref)
    WHERE entry_type = 'opening' AND status IN ('pending', 'approved');

-- Closing opening stock is permanent
CREATE OR REPLACE FUNCTION public.p4_keep_opening_closed() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF OLD.opening_closed_at IS NOT NULL AND NEW.opening_closed_at IS DISTINCT FROM OLD.opening_closed_at THEN
        RAISE EXCEPTION 'Opening stock has been closed and cannot be reopened.';
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS p4_settings_opening ON public.p4_settings;
CREATE TRIGGER p4_settings_opening BEFORE UPDATE ON public.p4_settings
    FOR EACH ROW EXECUTE FUNCTION public.p4_keep_opening_closed();

-- ---------------------------------------------------------------- guards

-- History is never edited or removed (removing a whole organisation is allowed)
CREATE OR REPLACE FUNCTION public.p4_block_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM crr_organizations WHERE id = OLD.organisation_id) THEN
        RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Stock history cannot be edited or deleted. Record a new entry instead.';
END $$;

DROP TRIGGER IF EXISTS p4_ledger_immutable ON public.p4_ledger;
CREATE TRIGGER p4_ledger_immutable BEFORE UPDATE OR DELETE ON public.p4_ledger
    FOR EACH ROW EXECUTE FUNCTION public.p4_block_change();

DROP TRIGGER IF EXISTS p4_lots_no_delete ON public.p4_lots;
CREATE TRIGGER p4_lots_no_delete BEFORE DELETE ON public.p4_lots
    FOR EACH ROW EXECUTE FUNCTION public.p4_block_change();

CREATE OR REPLACE FUNCTION public.p4_guard_lot() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.balance_qty <> 0 OR NEW.balance_pieces <> 0 THEN
            RAISE EXCEPTION 'A lot balance comes from the stock ledger and cannot be typed.';
        END IF;
        RETURN NEW;
    END IF;
    IF ROW(NEW.id, NEW.organisation_id, NEW.lot_no, NEW.item_id, NEW.parent_lot_id, NEW.vendor_name, NEW.key_type,
           NEW.tracking_no, NEW.sub_no, NEW.unit, NEW.expiry_date, NEW.initial_qty, NEW.unit_cost, NEW.received_date, NEW.source_ref)
       IS DISTINCT FROM
       ROW(OLD.id, OLD.organisation_id, OLD.lot_no, OLD.item_id, OLD.parent_lot_id, OLD.vendor_name, OLD.key_type,
           OLD.tracking_no, OLD.sub_no, OLD.unit, OLD.expiry_date, OLD.initial_qty, OLD.unit_cost, OLD.received_date, OLD.source_ref) THEN
        RAISE EXCEPTION 'A lot''s identity cannot be changed.';
    END IF;
    -- Depth 1 means somebody updated the table directly rather than through the ledger
    IF pg_trigger_depth() < 2 AND (NEW.balance_qty <> OLD.balance_qty OR NEW.balance_pieces <> OLD.balance_pieces) THEN
        RAISE EXCEPTION 'A lot balance comes from the stock ledger and cannot be typed.';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS p4_lots_guard ON public.p4_lots;
CREATE TRIGGER p4_lots_guard BEFORE INSERT OR UPDATE ON public.p4_lots
    FOR EACH ROW EXECUTE FUNCTION public.p4_guard_lot();

CREATE OR REPLACE FUNCTION public.p4_apply_ledger() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_balance NUMERIC; v_lot TEXT;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM p4_entries e WHERE e.id = NEW.entry_id AND e.organisation_id = NEW.organisation_id AND e.status = 'approved') THEN
        RAISE EXCEPTION 'Stock can only move for an approved entry.';
    END IF;
    UPDATE p4_lots
       SET balance_qty = balance_qty + NEW.qty,
           balance_pieces = GREATEST(balance_pieces + NEW.pieces, 0),
           status = CASE
               WHEN NEW.movement = 'dispatch' AND balance_qty + NEW.qty <= 0.001 THEN 'sold'
               WHEN NEW.movement = 'reversal' AND status = 'sold' THEN 'available'
               ELSE status END
     WHERE id = NEW.lot_id AND organisation_id = NEW.organisation_id
     RETURNING balance_qty, lot_no INTO v_balance, v_lot;
    IF v_lot IS NULL THEN RAISE EXCEPTION 'Lot not found.'; END IF;
    IF v_balance < -0.001 THEN RAISE EXCEPTION 'Not enough stock in %.', v_lot; END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS p4_ledger_apply ON public.p4_ledger;
CREATE TRIGGER p4_ledger_apply AFTER INSERT ON public.p4_ledger
    FOR EACH ROW EXECUTE FUNCTION public.p4_apply_ledger();

-- A decided entry is history; the only later change is marking a dispatch as reversed
CREATE OR REPLACE FUNCTION public.p4_guard_entry() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF OLD.status <> 'pending' AND NOT (OLD.status = 'approved' AND NEW.status = 'reversed' AND NEW.payload = OLD.payload) THEN
        RAISE EXCEPTION 'This entry has already been decided.';
    END IF;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS p4_entries_guard ON public.p4_entries;
CREATE TRIGGER p4_entries_guard BEFORE UPDATE ON public.p4_entries
    FOR EACH ROW EXECUTE FUNCTION public.p4_guard_entry();

-- ---------------------------------------------------------------- approval

CREATE OR REPLACE FUNCTION public.p4_next_lot_no(p_org UUID) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_n INT;
BEGIN
    INSERT INTO p4_settings (organisation_id) VALUES (p_org) ON CONFLICT (organisation_id) DO NOTHING;
    UPDATE p4_settings SET lot_counter = lot_counter + 1 WHERE organisation_id = p_org RETURNING lot_counter INTO v_n;
    RETURN 'LOT-' || lpad(v_n::text, 6, '0');
END $$;

/** Approve or reject one inbox entry. Everything happens in one transaction or not at all. */
CREATE OR REPLACE FUNCTION public.p4_decide_entry(
    p_org UUID, p_entry UUID, p_approve BOOLEAN, p_actor TEXT, p_note TEXT DEFAULT ''
) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    e p4_entries%ROWTYPE;
    s p4_settings%ROWTYPE;
    lot p4_lots%ROWTYPE;
    item p4_items%ROWTYPE;
    line JSONB;
    v_slug TEXT;
    v_approved BOOLEAN;
    v_ready BOOLEAN;
    v_vendor TEXT;
    v_key_type TEXT;
    v_track TEXT;
    v_sub TEXT;
    v_sku TEXT;
    v_unit TEXT;
    v_expiry DATE;
    v_qty NUMERIC;
    v_value NUMERIC;
    v_charges NUMERIC;
    v_new UUID;
    v_count INT := 0;
    v_consumed NUMERIC;
    v_waste NUMERIC;
    v_parts NUMERIC := 0;
    v_cost NUMERIC;
BEGIN
    SELECT * INTO e FROM p4_entries WHERE id = p_entry AND organisation_id = p_org FOR UPDATE;
    IF e.id IS NULL THEN RAISE EXCEPTION 'Entry not found.'; END IF;
    IF e.status <> 'pending' THEN RAISE EXCEPTION 'This entry has already been decided.'; END IF;

    UPDATE p4_entries
       SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
           decided_by = p_actor, decided_at = NOW(), decision_note = COALESCE(p_note, '')
     WHERE id = e.id;
    INSERT INTO p4_events (organisation_id, entry_id, action, detail, actor)
    VALUES (p_org, e.id, CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END, e.title, p_actor);
    IF NOT p_approve THEN RETURN jsonb_build_object('success', true, 'status', 'rejected'); END IF;

    INSERT INTO p4_settings (organisation_id) VALUES (p_org) ON CONFLICT (organisation_id) DO NOTHING;
    SELECT * INTO s FROM p4_settings WHERE organisation_id = p_org;

    IF e.entry_type IN ('receipt', 'opening') THEN
        v_vendor := COALESCE(e.payload->>'vendor_name', '');
        SELECT key_type INTO v_key_type FROM p4_vendor_rules
         WHERE organisation_id = p_org AND vendor_key = lower(regexp_replace(trim(v_vendor), '\s+', ' ', 'g'));
        v_key_type := COALESCE(v_key_type, s.default_key_type);

        IF e.entry_type = 'opening' THEN
            IF s.opening_closed_at IS NOT NULL THEN
                RAISE EXCEPTION 'Opening stock is closed. New stock comes in through approved purchases.';
            END IF;
        ELSE
        SELECT settings->>'org_slug' INTO v_slug FROM crr_organizations WHERE id = p_org;
        IF e.source_type <> 'p3_run' OR v_slug IS NULL OR v_slug !~ '^[a-z0-9_]{2,32}$' THEN
            RAISE EXCEPTION 'Lots can only be created from an approved purchase audit.';
        END IF;
        EXECUTE format(
            'SELECT approval_status = ''approved'' AND overall_status IS DISTINCT FROM ''critical'', p4_handoff_ready
               FROM %I WHERE id = $1::uuid AND organisation_id = $2 AND audit_type = ''purchase''',
            'org_' || v_slug || '_audit_runs')
          INTO v_approved, v_ready USING e.source_ref, p_org;
        -- P3 marks a purchase ready only when it carries a tracking number; untracked goods need approval alone
        IF NOT COALESCE(v_approved, false) OR (v_key_type <> 'none' AND NOT COALESCE(v_ready, false)) THEN
            RAISE EXCEPTION 'Lots can only be created from an approved purchase audit (with a tracking number where one is used).';
        END IF;
        END IF;
        IF jsonb_array_length(COALESCE(e.payload->'lines', '[]'::jsonb)) = 0 THEN
            RAISE EXCEPTION 'This receipt has no lines.';
        END IF;
        IF (SELECT count(*) FROM p4_lots WHERE organisation_id = p_org) + jsonb_array_length(e.payload->'lines') > 100000 THEN
            RAISE EXCEPTION 'The plan limit of 100,000 stored lots has been reached.';
        END IF;

        FOR line IN SELECT * FROM jsonb_array_elements(e.payload->'lines') LOOP
            v_track := upper(trim(COALESCE(line->>'tracking_no', '')));
            v_sub := upper(trim(COALESCE(line->>'sub_no', '')));
            v_expiry := NULLIF(line->>'expiry_date', '')::date;
            -- Opening stock can mix vendors, each with its own way of tracking
            IF e.entry_type = 'opening' THEN
                v_vendor := COALESCE(line->>'vendor_name', '');
                v_key_type := NULL;
                SELECT key_type INTO v_key_type FROM p4_vendor_rules
                 WHERE organisation_id = p_org AND vendor_key = lower(regexp_replace(trim(v_vendor), '\s+', ' ', 'g'));
                v_key_type := COALESCE(v_key_type, s.default_key_type);
            END IF;
            IF v_key_type <> 'none' AND v_track = '' THEN
                RAISE EXCEPTION 'Blocked: % number is required for material from %.', v_key_type, COALESCE(NULLIF(v_vendor, ''), 'this vendor');
            END IF;
            IF s.expiry_mode = 'required' AND v_expiry IS NULL THEN RAISE EXCEPTION 'Every lot needs an expiry date.'; END IF;

            v_qty := COALESCE(
                NULLIF(line->>(s.qty_basis || '_qty'), '')::numeric,
                NULLIF(line->>'measured_qty', '')::numeric,
                NULLIF(line->>'invoice_qty', '')::numeric,
                NULLIF(line->>'theoretical_qty', '')::numeric);
            IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'Every lot needs a quantity above zero.'; END IF;

            v_sku := upper(trim(COALESCE(line->>'sku_code', '')));
            IF v_sku = '' THEN RAISE EXCEPTION 'Every lot needs an item code.'; END IF;
            v_unit := COALESCE(NULLIF(line->>'unit', ''), s.default_unit);
            SELECT * INTO item FROM p4_items WHERE organisation_id = p_org AND sku_code = v_sku;
            IF item.id IS NULL THEN
                IF (SELECT count(*) FROM p4_items WHERE organisation_id = p_org) >= 10000 THEN
                    RAISE EXCEPTION 'The plan limit of 10,000 items (SKUs) has been reached.';
                END IF;
                INSERT INTO p4_items (organisation_id, sku_code, name, unit, hsn)
                VALUES (p_org, v_sku, COALESCE(NULLIF(line->>'item_name', ''), v_sku), v_unit, COALESCE(line->>'hsn', ''))
                RETURNING * INTO item;
            ELSIF item.unit <> v_unit THEN
                RAISE EXCEPTION 'Item % is stocked in %, not %.', v_sku, item.unit, v_unit;
            END IF;

            IF v_key_type = 'serial' THEN
                IF v_qty <> 1 THEN RAISE EXCEPTION 'Each serial number is one unit.'; END IF;
                IF EXISTS (SELECT 1 FROM p4_lots WHERE organisation_id = p_org AND item_id = item.id AND tracking_no = v_track AND balance_qty > 0) THEN
                    RAISE EXCEPTION 'Serial number % is already in stock.', v_track;
                END IF;
            END IF;

            v_value := COALESCE(NULLIF(line->>'purchase_value', '')::numeric, 0);
            v_charges := COALESCE(NULLIF(line->>'charges_value', '')::numeric, 0);
            IF v_value < 0 OR v_charges < 0 THEN RAISE EXCEPTION 'Values cannot be negative.'; END IF;

            INSERT INTO p4_lots (organisation_id, lot_no, item_id, vendor_name, key_type, tracking_no, sub_no, unit, attributes, expiry_date,
                invoice_qty, theoretical_qty, measured_qty, initial_qty, unit_cost, purchase_value, charges_value,
                received_date, source_type, source_ref, source_entry_id)
            VALUES (p_org, p4_next_lot_no(p_org), item.id, v_vendor, v_key_type, v_track, v_sub, item.unit,
                COALESCE(line->'attributes', '{}'::jsonb), v_expiry,
                NULLIF(line->>'invoice_qty', '')::numeric, NULLIF(line->>'theoretical_qty', '')::numeric,
                NULLIF(line->>'measured_qty', '')::numeric, v_qty, (v_value + v_charges) / v_qty, v_value, v_charges,
                COALESCE(NULLIF(line->>'received_date', '')::date, NULLIF(e.payload->>'received_date', '')::date, CURRENT_DATE),
                e.source_type, e.source_ref, e.id)
            RETURNING id INTO v_new;

            INSERT INTO p4_ledger (organisation_id, lot_id, entry_id, movement, qty, unit, pieces, unit_cost, source_type, source_ref, created_by)
            VALUES (p_org, v_new, e.id, e.entry_type, v_qty, item.unit, COALESCE(NULLIF(line->>'pieces', '')::numeric, 0),
                (v_value + v_charges) / v_qty, e.source_type, e.source_ref, p_actor);
            v_count := v_count + 1;
        END LOOP;

    ELSIF e.entry_type = 'dispatch' THEN
        -- Supply-only lines are recorded on the entry and do not change stock
        FOR line IN SELECT * FROM jsonb_array_elements(COALESCE(e.payload->'lines', '[]'::jsonb)) LOOP
            SELECT * INTO lot FROM p4_lots WHERE id = (line->>'lot_id')::uuid AND organisation_id = p_org FOR UPDATE;
            IF lot.id IS NULL THEN RAISE EXCEPTION 'Lot not found.'; END IF;
            v_qty := NULLIF(line->>'qty', '')::numeric;
            IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'Dispatch quantity must be above zero.'; END IF;
            IF v_qty > lot.balance_qty + 0.001 THEN
                RAISE EXCEPTION 'Not enough stock in %: % % available, % requested.', lot.lot_no, trim_scale(round(lot.balance_qty, 3)), lot.unit, v_qty;
            END IF;
            IF lot.status IN ('hold', 'reserved') OR lot.expiry_date < CURRENT_DATE THEN
                IF trim(e.override_reason) = '' THEN
                    RAISE EXCEPTION '% is % and needs an override reason before dispatch.', lot.lot_no,
                        CASE WHEN lot.status = 'hold' THEN 'on hold' WHEN lot.status = 'reserved' THEN 'reserved' ELSE 'expired' END;
                END IF;
                INSERT INTO p4_events (organisation_id, lot_id, entry_id, action, detail, actor)
                VALUES (p_org, lot.id, e.id, 'override', 'Dispatched with override: ' || e.override_reason, p_actor);
            END IF;
            INSERT INTO p4_ledger (organisation_id, lot_id, entry_id, movement, qty, unit, pieces, unit_cost, source_type, source_ref, created_by)
            VALUES (p_org, lot.id, e.id, 'dispatch', -LEAST(v_qty, lot.balance_qty), lot.unit, -COALESCE(NULLIF(line->>'pieces', '')::numeric, 0),
                lot.unit_cost, e.source_type, e.source_ref, p_actor);
            v_count := v_count + 1;
        END LOOP;

    ELSIF e.entry_type = 'split' THEN
        SELECT * INTO lot FROM p4_lots WHERE id = (e.payload->>'parent_lot_id')::uuid AND organisation_id = p_org FOR UPDATE;
        IF lot.id IS NULL THEN RAISE EXCEPTION 'Parent lot not found.'; END IF;
        IF lot.key_type = 'serial' THEN RAISE EXCEPTION 'A serial-numbered unit cannot be split.'; END IF;
        v_consumed := NULLIF(e.payload->>'consumed_qty', '')::numeric;
        v_waste := COALESCE(NULLIF(e.payload->>'waste_qty', '')::numeric, 0);
        SELECT COALESCE(sum((o->>'qty')::numeric), 0) INTO v_parts
          FROM jsonb_array_elements(COALESCE(e.payload->'parts', '[]'::jsonb)) o;
        IF v_consumed IS NULL OR v_consumed <= 0 OR v_waste < 0 THEN RAISE EXCEPTION 'Enter the quantity that was split.'; END IF;
        IF abs(v_consumed - v_parts - v_waste) > v_consumed * 0.001 + 0.001 THEN
            RAISE EXCEPTION 'New lots (%) plus waste (%) must equal the quantity split (%).', v_parts, v_waste, v_consumed;
        END IF;
        IF v_parts + v_waste > lot.balance_qty + 0.001 THEN
            RAISE EXCEPTION 'Not enough stock in %: % % available.', lot.lot_no, trim_scale(round(lot.balance_qty, 3)), lot.unit;
        END IF;
        IF lot.status <> 'available' AND trim(e.override_reason) = '' THEN
            RAISE EXCEPTION '% is % and needs an override reason before splitting.', lot.lot_no, lot.status;
        END IF;

        -- Cost share by quantity; waste cost is carried by the new lots when the setting says so
        v_cost := CASE WHEN s.absorb_waste_cost AND v_parts > 0
                       THEN lot.unit_cost * (v_parts + v_waste) / v_parts ELSE lot.unit_cost END;

        IF v_parts > 0 THEN
            INSERT INTO p4_ledger (organisation_id, lot_id, entry_id, movement, qty, unit, unit_cost, source_type, source_ref, created_by)
            VALUES (p_org, lot.id, e.id, 'split_out', -v_parts, lot.unit, lot.unit_cost, e.source_type, e.source_ref, p_actor);
        END IF;
        IF v_waste > 0 THEN
            INSERT INTO p4_ledger (organisation_id, lot_id, entry_id, movement, qty, unit, unit_cost, source_type, source_ref, created_by)
            VALUES (p_org, lot.id, e.id, 'waste', -v_waste, lot.unit, lot.unit_cost, e.source_type, e.source_ref, p_actor);
        END IF;

        IF (SELECT count(*) FROM p4_lots WHERE organisation_id = p_org) + jsonb_array_length(COALESCE(e.payload->'parts', '[]'::jsonb)) > 100000 THEN
            RAISE EXCEPTION 'The plan limit of 100,000 stored lots has been reached.';
        END IF;
        FOR line IN SELECT * FROM jsonb_array_elements(COALESCE(e.payload->'parts', '[]'::jsonb)) LOOP
            v_qty := NULLIF(line->>'qty', '')::numeric;
            IF v_qty IS NULL OR v_qty <= 0 THEN RAISE EXCEPTION 'Every new lot needs a quantity above zero.'; END IF;
            INSERT INTO p4_lots (organisation_id, lot_no, item_id, parent_lot_id, vendor_name, key_type, tracking_no, sub_no, unit, attributes,
                expiry_date, initial_qty, unit_cost, purchase_value, received_date, source_type, source_ref, source_entry_id)
            VALUES (p_org, p4_next_lot_no(p_org), lot.item_id, lot.id, lot.vendor_name, lot.key_type, lot.tracking_no, lot.sub_no, lot.unit,
                lot.attributes || CASE WHEN COALESCE(line->>'note', '') = '' THEN '{}'::jsonb ELSE jsonb_build_object('Note', line->>'note') END,
                lot.expiry_date, v_qty, v_cost, v_cost * v_qty, lot.received_date, 'split', lot.lot_no, e.id)
            RETURNING id INTO v_new;
            INSERT INTO p4_ledger (organisation_id, lot_id, entry_id, movement, qty, unit, pieces, unit_cost, source_type, source_ref, created_by)
            VALUES (p_org, v_new, e.id, 'split_in', v_qty, lot.unit, COALESCE(NULLIF(line->>'pieces', '')::numeric, 0), v_cost, e.source_type, lot.lot_no, p_actor);
            -- New lots keep the parent's certificates
            INSERT INTO p4_certificates (organisation_id, lot_id, cert_type, file_name, storage_path, uploaded_by)
            SELECT organisation_id, v_new, cert_type, file_name, storage_path, uploaded_by FROM p4_certificates WHERE lot_id = lot.id;
            v_count := v_count + 1;
        END LOOP;

    ELSIF e.entry_type = 'reversal' THEN
        UPDATE p4_entries SET status = 'reversed'
         WHERE id = e.reverses_entry_id AND organisation_id = p_org AND entry_type = 'dispatch' AND status = 'approved';
        IF NOT FOUND THEN RAISE EXCEPTION 'Only an approved dispatch can be reversed.'; END IF;
        INSERT INTO p4_ledger (organisation_id, lot_id, entry_id, movement, qty, unit, pieces, unit_cost, source_type, source_ref, created_by)
        SELECT organisation_id, lot_id, e.id, 'reversal', -qty, unit, -pieces, unit_cost, 'reversal', source_ref, p_actor
          FROM p4_ledger WHERE entry_id = e.reverses_entry_id;
    END IF;

    RETURN jsonb_build_object('success', true, 'status', 'approved', 'lines', v_count);
END $$;

-- ---------------------------------------------------------------- reporting

/** One row per lot with age, carrying cost and break-even, calculated as of today. */
CREATE OR REPLACE VIEW public.p4_lot_view WITH (security_invoker = true) AS
SELECT l.*, i.sku_code, i.name AS item_name,
       (CURRENT_DATE - l.received_date) AS age_days,
       l.expiry_date - CURRENT_DATE AS expires_in_days,
       COALESCE(l.expiry_date < CURRENT_DATE, false) AS expired,
       l.balance_qty * l.unit_cost AS stock_value,
       l.balance_qty * l.unit_cost * COALESCE(s.carrying_rate_pct, 14) / 100 * GREATEST(CURRENT_DATE - l.received_date, 0) / 365 AS carrying_cost,
       l.unit_cost * (1 + COALESCE(s.carrying_rate_pct, 14) / 100 * GREATEST(CURRENT_DATE - l.received_date, 0) / 365) AS break_even_per_kg
  FROM public.p4_lots l
  JOIN public.p4_items i ON i.id = l.item_id
  LEFT JOIN public.p4_settings s ON s.organisation_id = l.organisation_id;

/** Dashboard totals, added up in the database so 100,000 lots stay fast. Quantities are per unit. */
CREATE OR REPLACE FUNCTION public.p4_summary(p_org UUID) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_days INT[]; v_alert INT; v_result JSONB; v_ageing JSONB := '[]'::jsonb; v_from INT := 0; v_to INT; i INT;
BEGIN
    SELECT ageing_days, expiry_alert_days INTO v_days, v_alert FROM p4_settings WHERE organisation_id = p_org;
    v_days := COALESCE(v_days, ARRAY[30, 60, 90, 180]);
    v_alert := COALESCE(v_alert, 30);
    FOR i IN 1 .. array_length(v_days, 1) + 1 LOOP
        v_to := v_days[i];
        v_ageing := v_ageing || (
            SELECT jsonb_build_object(
                'label', CASE WHEN v_to IS NULL THEN 'Over ' || v_from - 1 || ' days' ELSE v_from || '-' || v_to || ' days' END,
                'lots', count(*), 'value', COALESCE(sum(stock_value), 0))
              FROM p4_lot_view
             WHERE organisation_id = p_org AND balance_qty > 0 AND age_days >= v_from AND (v_to IS NULL OR age_days <= v_to));
        v_from := v_to + 1;
    END LOOP;

    SELECT jsonb_build_object(
        'lots_in_stock', count(*) FILTER (WHERE balance_qty > 0),
        'lots_stored', count(*),
        'stock_value', COALESCE(sum(stock_value), 0),
        'carrying_cost', COALESCE(sum(carrying_cost), 0),
        'expired_lots', count(*) FILTER (WHERE balance_qty > 0 AND expired),
        'expiring_lots', count(*) FILTER (WHERE balance_qty > 0 AND NOT expired AND expires_in_days <= v_alert)
    ) INTO v_result FROM p4_lot_view WHERE organisation_id = p_org;

    RETURN v_result || jsonb_build_object(
        'ageing', v_ageing,
        'units', (SELECT COALESCE(jsonb_agg(u ORDER BY u->>'unit'), '[]'::jsonb) FROM (
            SELECT jsonb_build_object('unit', unit,
                'qty', sum(balance_qty),
                'available', COALESCE(sum(balance_qty) FILTER (WHERE status = 'available' AND NOT expired), 0),
                'held', COALESCE(sum(balance_qty) FILTER (WHERE status = 'hold'), 0),
                'reserved', COALESCE(sum(balance_qty) FILTER (WHERE status = 'reserved'), 0),
                'waste', (SELECT COALESCE(-sum(qty), 0) FROM p4_ledger g WHERE g.organisation_id = p_org AND g.movement = 'waste' AND g.unit = v.unit)) AS u
              FROM p4_lot_view v WHERE organisation_id = p_org GROUP BY unit) x),
        'skus', (SELECT count(*) FROM p4_items WHERE organisation_id = p_org),
        'pending_entries', (SELECT count(*) FROM p4_entries WHERE organisation_id = p_org AND status = 'pending')
    );
END $$;

-- ---------------------------------------------------------------- access: the server only

DO $$
DECLARE t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY['p4_settings', 'p4_vendor_rules', 'p4_items', 'p4_entries', 'p4_lots', 'p4_ledger', 'p4_certificates', 'p4_events'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
        EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', t);
    END LOOP;
END $$;
REVOKE ALL ON public.p4_lot_view FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.p4_lot_view TO service_role;

REVOKE EXECUTE ON FUNCTION public.p4_decide_entry(UUID, UUID, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.p4_decide_entry(UUID, UUID, BOOLEAN, TEXT, TEXT) TO service_role;
REVOKE EXECUTE ON FUNCTION public.p4_next_lot_no(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.p4_next_lot_no(UUID) TO service_role;
REVOKE EXECUTE ON FUNCTION public.p4_summary(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.p4_summary(UUID) TO service_role;

-- Private storage for certificate files
DO $$
BEGIN
    IF to_regclass('storage.buckets') IS NOT NULL THEN
        INSERT INTO storage.buckets (id, name, public) VALUES ('p4-certificates', 'p4-certificates', false)
        ON CONFLICT (id) DO NOTHING;
    END IF;
END $$;

NOTIFY pgrst, 'reload schema';
