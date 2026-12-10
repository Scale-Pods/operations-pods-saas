// Database reads and writes the CRR web app needs. The browser calls these through /api/crr/*.
import { db, fetchAll } from './crrAnalyzer.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9_]{2,32}$/;
const ORDER_CAP = 50000;

export async function runCrrTenants() {
  const { data, error } = await db()
    .from('crr_organizations')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) return { success: false, error: `Supabase error: ${error.message}` };

  // Only what the app displays; the rest of settings (webhook URLs etc.) stays on the server
  const organizations = (data || []).map((row) => ({
    id: row.id,
    organization_name: row.organization_name,
    industry_vertical: row.industry_vertical,
    currency: row.currency,
    salesperson_notification_contact: row.salesperson_notification_contact,
    created_at: row.created_at,
    settings: { org_slug: row.settings?.org_slug, tables: row.settings?.tables }
  }));
  return { success: true, organizations };
}

export async function runCrrDashboard({ orgId, orgSlug } = {}) {
  if (!UUID_RE.test(String(orgId || '')) || !SLUG_RE.test(String(orgSlug || ''))) {
    return { success: false, error: 'A valid organization is required.' };
  }
  const orders = `org_${orgSlug}_orders`;
  const predictions = `org_${orgSlug}_predictions`;
  const byOrg = (table, columns = '*') => db().from(table).select(columns).eq('organisation_id', orgId);

  const [custRes, contactRes, predRes, countRes, sheetRes, orderRes] = await Promise.all([
    fetchAll(() => byOrg('crr_customers').order('id')),
    fetchAll(() => byOrg('crr_contacts').order('id')),
    fetchAll(() => byOrg(predictions).order('id')),
    db().from(orders).select('id', { count: 'exact', head: true }).eq('organisation_id', orgId),
    byOrg('crr_sheets_config').order('created_at', { ascending: false }),
    fetchAll(
      () =>
        byOrg(orders, 'id, customer_id, total_amount, unit_price, order_date, product_name, quantity, quantity_unit')
          .order('order_date', { ascending: false })
          .order('id'),
      ORDER_CAP
    )
  ]);

  // A new organization may not have every table yet, so a failed read just comes back empty
  if (custRes.error) return { success: false, error: `Supabase error: ${custRes.error.message}` };

  return {
    success: true,
    customers: custRes.data,
    contacts: contactRes.data,
    predictions: predRes.data,
    orders: orderRes.data,
    ordersCount: countRes.count || 0,
    sheets: sheetRes.data || []
  };
}

export async function runCrrProvision(params = {}) {
  const orgName = String(params.orgName || '').trim();
  const orgSlug = String(params.orgSlug || '');
  if (!orgName || !SLUG_RE.test(orgSlug)) {
    return { success: false, error: 'Organization name and a slug of at least 2 characters are required.' };
  }

  const { data, error } = await db().rpc('provision_org_tables', {
    p_org_name: orgName,
    p_org_slug: orgSlug,
    p_industry: params.industry || '',
    p_currency: params.currency || 'USD',
    p_prediction_window_days: params.predictionWindowDays || 7,
    p_sales_contact: params.salesEmail || params.salesRep || '',
    p_n8n_webhook: params.n8nWebhookUrl || ''
  });
  if (error) {
    return {
      success: false,
      error: `Could not create the organization (${error.message}). Run supabase_provision_org_tables.sql in your Supabase SQL Editor once.`
    };
  }

  const orgId = data?.org_id;
  const warnings = [];

  if (orgId && params.sheets?.length) {
    const rows = params.sheets.map((s) => ({
      organisation_id: orgId,
      source_name: s.name,
      source_type: s.type,
      sheet_purpose: s.type === 'previous_orders' ? 'orders' : s.type === 'customer_contacts' ? 'contacts' : 'custom',
      spreadsheet_id: String(s.url || '').match(/\/d\/([a-zA-Z0-9-_]+)/)?.[1] || '',
      sheet_url: s.url || 'pending',
      tab_name: s.tabName || 'Sheet1',
      description: `${s.description || ''}\n\nColumns:\n${s.columnDetails || ''}`.trim(),
      detected_columns: s.columnDetails
        ? s.columnDetails.split(/[\n,]+/).map((c) => c.trim()).filter(Boolean)
        : [],
      column_mappings: {},
      mapping_status: 'pending',
      is_active: true,
      sync_status: s.status || 'connected'
    }));
    const { error: sheetError } = await db().from('crr_sheets_config').insert(rows);
    if (sheetError) warnings.push(`Data sources were not saved: ${sheetError.message}`);
  }

  if (orgId && params.touchpoints?.length) {
    const { data: orgRow } = await db().from('crr_organizations').select('settings').eq('id', orgId).maybeSingle();
    const settings = { ...(orgRow?.settings || {}), touchpoints: params.touchpoints };
    const { error: touchError } = await db().from('crr_organizations').update({ settings }).eq('id', orgId);
    if (touchError) warnings.push(`Follow-up schedule was not saved: ${touchError.message}`);
  }

  return { success: true, orgId, orgSlug: data?.org_slug || orgSlug, warnings };
}
