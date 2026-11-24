export const SUPABASE_SQL_SCHEMA = `-- Operations Pod SaaS - Customer Reorder & Quotation Engine (CRR)
-- Supabase SQL Schema for Sheets, Customers, Reorder Cycles, and Quotes

-- 1. Organizations & Settings
CREATE TABLE IF NOT EXISTS crr_organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    industry TEXT,
    currency TEXT DEFAULT 'USD',
    prediction_window_days INT DEFAULT 7,
    sales_rep_name TEXT,
    sales_rep_email TEXT,
    n8n_webhook_url TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Connected Google Sheets Configurations
CREATE TABLE IF NOT EXISTS crr_sheets_config (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID REFERENCES crr_organizations(id) ON DELETE CASCADE,
    sheet_type TEXT NOT NULL, -- 'previous_orders', 'customer_contacts', 'custom'
    sheet_name TEXT NOT NULL,
    sheet_url TEXT NOT NULL,
    tab_name TEXT DEFAULT 'Sheet1',
    description TEXT,
    column_details TEXT,
    row_count INT DEFAULT 0,
    sync_status TEXT DEFAULT 'pending', -- 'connected', 'syncing', 'error', 'pending'
    last_synced_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Customers & Reorder History
CREATE TABLE IF NOT EXISTS crr_customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID REFERENCES crr_organizations(id) ON DELETE CASCADE,
    customer_code TEXT,
    customer_name TEXT NOT NULL,
    contact_person TEXT,
    phone TEXT,
    email TEXT,
    city TEXT,
    sales_rep TEXT,
    avg_cycle_days INT DEFAULT 30,
    total_orders_count INT DEFAULT 0,
    lifetime_value NUMERIC(15, 2) DEFAULT 0,
    preferred_products TEXT[],
    last_order_date DATE,
    next_predicted_date DATE,
    health_score TEXT DEFAULT 'healthy', -- 'healthy', 'at_risk', 'dormant'
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Reorder Cycles & Outreach Tracking
CREATE TABLE IF NOT EXISTS crr_reorder_cycles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID REFERENCES crr_organizations(id) ON DELETE CASCADE,
    customer_id UUID REFERENCES crr_customers(id) ON DELETE CASCADE,
    stage TEXT NOT NULL DEFAULT 'prediction_due', 
    -- 'prediction_due', 'day0_outreach', 'interest_captured', 'rate_requested', 'quote_sent', 'order_confirmed', 'dormant'
    current_touchpoint TEXT,
    next_scheduled_touchpoint TEXT,
    predicted_reorder_date DATE NOT NULL,
    reorder_probability INT DEFAULT 85,
    product_preference TEXT,
    last_quantity TEXT,
    last_order_value NUMERIC(15, 2),
    interest_captured_note TEXT,
    rate_status TEXT DEFAULT 'not_requested', -- 'pending_salesperson', 'rates_confirmed', 'quote_dispatched'
    suggested_unit_rate NUMERIC(12, 2),
    confirmed_unit_rate NUMERIC(12, 2),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Quotations
CREATE TABLE IF NOT EXISTS crr_quotations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID REFERENCES crr_organizations(id) ON DELETE CASCADE,
    reorder_cycle_id UUID REFERENCES crr_reorder_cycles(id) ON DELETE SET NULL,
    quote_number TEXT NOT NULL UNIQUE,
    customer_name TEXT NOT NULL,
    contact_person TEXT,
    sales_rep TEXT,
    items JSONB DEFAULT '[]'::jsonb,
    subtotal NUMERIC(15, 2) NOT NULL DEFAULT 0,
    tax NUMERIC(15, 2) NOT NULL DEFAULT 0,
    total NUMERIC(15, 2) NOT NULL DEFAULT 0,
    status TEXT DEFAULT 'draft', -- 'draft', 'pending_approval', 'delivered', 'accepted', 'expired'
    channel_delivered TEXT DEFAULT 'whatsapp',
    valid_until DATE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable Row Level Security (RLS)
ALTER TABLE crr_organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE crr_sheets_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE crr_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE crr_reorder_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE crr_quotations ENABLE ROW LEVEL SECURITY;

-- Default public access policy (customizable for multi-tenant auth)
CREATE POLICY "Allow authenticated read/write on crr_organizations" ON crr_organizations FOR ALL USING (true);
CREATE POLICY "Allow authenticated read/write on crr_sheets_config" ON crr_sheets_config FOR ALL USING (true);
CREATE POLICY "Allow authenticated read/write on crr_customers" ON crr_customers FOR ALL USING (true);
CREATE POLICY "Allow authenticated read/write on crr_reorder_cycles" ON crr_reorder_cycles FOR ALL USING (true);
CREATE POLICY "Allow authenticated read/write on crr_quotations" ON crr_quotations FOR ALL USING (true);
`;
