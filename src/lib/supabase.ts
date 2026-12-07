import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { SheetConfig, TenantOrganization, ReorderCycleItem, CustomerHistory } from '../types';

const HARDCODED_SUPABASE_URL = 'https://tldeojytpamsdwbgnzjc.supabase.co';
const HARDCODED_SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRsZGVvanl0cGFtc2R3YmduempjIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc5NTgzNzg2MCwiZXhwIjoyMTExNDEzODYwfQ.jljOCH-AvYMfwUnruZVS5th8iPLwJBEVjTeoOtL-oJA';

export const getStoredSupabaseConfig = () => {
  return {
    url: HARDCODED_SUPABASE_URL,
    anonKey: HARDCODED_SUPABASE_KEY
  };
};

let clientInstance: SupabaseClient | null = null;

export const resetSupabaseClient = () => {
  clientInstance = null;
};

export const saveSupabaseConfig = (_url: string, _anonKey: string) => {
  resetSupabaseClient();
};

export const getSupabaseClient = (): SupabaseClient | null => {
  const { url, anonKey } = getStoredSupabaseConfig();
  if (!url || !anonKey) return null;

  if (!clientInstance) {
    try {
      clientInstance = createClient(url, anonKey);
    } catch (e) {
      console.warn('Failed to initialize Supabase client:', e);
      return null;
    }
  }
  return clientInstance;
};

export const sanitizeOrgSlug = (input: string): string => {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return (cleaned || 'my_org').slice(0, 32);
};

export const getOrgTableNames = (orgSlug: string) => {
  const slug = sanitizeOrgSlug(orgSlug);
  return {
    orders: `org_${slug}_orders`,
    predictions: `org_${slug}_predictions`,
    outreach: `org_${slug}_outreach`,
  };
};

const extractSpreadsheetId = (url: string): string => {
  const match = url.match(/\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : '';
};

export interface ProvisionResult {
  success: boolean;
  mode: 'supabase_live' | 'local_fallback';
  message: string;
  tenant: TenantOrganization;
}

export const testSupabaseConnection = async (): Promise<{
  connected: boolean;
  rpcReady: boolean;
  message: string;
}> => {
  const client = getSupabaseClient();
  if (!client) {
    return {
      connected: false,
      rpcReady: false,
      message: 'Missing Supabase credentials.'
    };
  }

  try {
    const { error } = await client.from('crr_organizations').select('id').limit(1);
    if (!error) {
      return {
        connected: true,
        rpcReady: true,
        message: 'Connected to Supabase (crr_organizations reachable).'
      };
    }

    return {
      connected: false,
      rpcReady: false,
      message: `Supabase error: ${error.message}`
    };
  } catch (err: any) {
    return {
      connected: false,
      rpcReady: false,
      message: err?.message || 'Network error connecting to Supabase.'
    };
  }
};

export const provisionOrgTablesInSupabase = async (params: {
  orgName: string;
  orgSlug?: string;
  industry?: string;
  currency?: string;
  predictionWindowDays?: number;
  salesRep?: string;
  salesEmail?: string;
  n8nWebhookUrl?: string;
  sheets?: SheetConfig[];
}): Promise<ProvisionResult> => {
  const slug = sanitizeOrgSlug(params.orgSlug || params.orgName);
  const tables = getOrgTableNames(slug);

  const baseTenant: TenantOrganization = {
    id: `org-${Date.now()}`,
    orgName: params.orgName,
    orgSlug: slug,
    industry: params.industry || '',
    currency: params.currency || 'USD',
    salesRep: params.salesRep || '',
    salesEmail: params.salesEmail || '',
    tables,
    provisionedInSupabase: false,
    createdAt: new Date().toISOString()
  };

  const client = getSupabaseClient();
  if (!client) {
    return {
      success: true,
      mode: 'local_fallback',
      message: 'Saved locally (Supabase client unavailable).',
      tenant: baseTenant
    };
  }

  try {
    const { data, error } = await client.rpc('provision_org_tables', {
      p_org_name: params.orgName,
      p_org_slug: slug,
      p_industry: params.industry || '',
      p_currency: params.currency || 'USD',
      p_prediction_window_days: params.predictionWindowDays || 7,
      p_sales_contact: params.salesEmail || params.salesRep || '',
      p_n8n_webhook: params.n8nWebhookUrl || ''
    } as any);

    if (error) {
      return {
        success: false,
        mode: 'local_fallback',
        message: `Supabase RPC provision_org_tables not installed yet (${error.message}). Run src/lib/supabaseSchema.ts in your Supabase SQL Editor once.`,
        tenant: baseTenant
      };
    }

    const rpcResult = data as any;
    const orgId = rpcResult?.org_id || baseTenant.id;
    const provisionedTenant: TenantOrganization = {
      ...baseTenant,
      id: orgId,
      orgSlug: rpcResult?.org_slug || slug,
      provisionedInSupabase: true
    };

    // Save Google Sheets configs into existing shared crr_sheets_config table
    if (params.sheets && params.sheets.length > 0 && rpcResult?.org_id) {
      const sheetRows = params.sheets.map(s => ({
        organisation_id: orgId,
        source_name: s.name,
        source_type: s.type,
        sheet_purpose: s.type === 'previous_orders' ? 'orders' : s.type === 'customer_contacts' ? 'contacts' : 'custom',
        spreadsheet_id: extractSpreadsheetId(s.url || ''),
        sheet_url: s.url || 'pending',
        tab_name: s.tabName || 'Sheet1',
        description: `${s.description || ''}\n\nColumns:\n${s.columnDetails || ''}`.trim(),
        detected_columns: s.columnDetails
          ? s.columnDetails.split(/[\n,]+/).map(c => c.trim()).filter(Boolean)
          : [],
        column_mappings: {},
        mapping_status: 'pending',
        is_active: true,
        sync_status: s.status || 'connected'
      }));

      await client.from('crr_sheets_config').insert(sheetRows as any);
    }

    return {
      success: true,
      mode: 'supabase_live',
      message: `Created ${tables.orders}, ${tables.predictions}, and ${tables.outreach} in Supabase for ${params.orgName}!`,
      tenant: provisionedTenant
    };
  } catch (err: any) {
    return {
      success: false,
      mode: 'local_fallback',
      message: err?.message || 'Failed to call Supabase RPC.',
      tenant: baseTenant
    };
  }
};

export const fetchTenantRegistryFromSupabase = async (): Promise<TenantOrganization[] | null> => {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('crr_organizations')
      .select('*')
      .order('created_at', { ascending: false });

    if (error || !data) return null;

    return data.map((row: any) => {
      const slug = row.settings?.org_slug || sanitizeOrgSlug(row.organization_name || 'org');
      return {
        id: row.id,
        orgName: row.organization_name,
        orgSlug: slug,
        industry: row.industry_vertical || '',
        currency: row.currency || 'USD',
        salesRep: row.salesperson_notification_contact || '',
        salesEmail: row.salesperson_notification_contact || '',
        tables: getOrgTableNames(slug),
        provisionedInSupabase: Boolean(row.settings?.tables),
        createdAt: row.created_at
      };
    });
  } catch {
    return null;
  }
};

export const triggerDirectCrrIngest = async (params: {
  orgId: string;
  orgSlug: string;
  orgName: string;
  industry?: string;
  sheets: SheetConfig[];
  force?: boolean;
}): Promise<{
  success: boolean;
  error?: string;
  customersCount?: number;
  ordersUpserted?: number;
  warnings?: string[];
  needsConfirmation?: boolean;
  mappingWarning?: { source: string; mapping: Record<string, any>; missing: string[] };
  skippedRows?: { noCustomer: number; noDate: number; zeroQty: number };
}> => {
  try {
    const res = await fetch('/api/crr/ingest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to reach /api/crr/ingest' };
  }
};

export const triggerDirectCrrPredict = async (params: {
  orgId: string;
  orgSlug: string;
  orgName: string;
  industry?: string;
  predictionWindowDays?: number;
  customerId?: string;
}): Promise<{
  success: boolean;
  error?: string;
  predictionsUpserted?: number;
}> => {
  try {
    const res = await fetch('/api/crr/predict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to reach /api/crr/predict' };
  }
};

export const triggerDirectCrrAnalysis = async (params: {
  orgId: string;
  orgSlug: string;
  orgName: string;
  predictionWindowDays?: number;
  sheets: SheetConfig[];
}): Promise<{
  success: boolean;
  error?: string;
  customersProcessed?: number;
  ordersUpserted?: number;
  predictionsUpserted?: number;
}> => {
  try {
    const res = await fetch('/api/crr/sync-analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to reach /api/crr/sync-analyze' };
  }
};

export interface OrderPreviewRow {
  id: string;
  customerName: string;
  orderDate: string;
  productName: string;
  quantity: number;
  quantityUnit: string;
  totalAmount: number;
}

export const fetchOrgLiveDashboardData = async (
  orgId: string,
  orgSlug: string
): Promise<{
  customers: CustomerHistory[];
  predictions: ReorderCycleItem[];
  ordersCount: number;
  ordersPreview: OrderPreviewRow[];
  sheets: SheetConfig[];
} | null> => {
  const client = getSupabaseClient();
  if (!client || !orgId || !String(orgId).match(/^[0-9a-f-]{36}$/i)) return null;

  try {
    const tables = getOrgTableNames(orgSlug);
    const [
      { data: custRows },
      { data: contactRows },
      { data: predRows },
      { count: ordersCount },
      { data: sheetRows },
      { data: orderRows }
    ] = await Promise.all([
      client.from('crr_customers').select('*').eq('organisation_id', orgId),
      client.from('crr_contacts').select('*').eq('organisation_id', orgId),
      client.from(tables.predictions).select('*').eq('organisation_id', orgId),
      client.from(tables.orders).select('id', { count: 'exact', head: true }).eq('organisation_id', orgId),
      client.from('crr_sheets_config').select('*').eq('organisation_id', orgId).order('created_at', { ascending: false }),
      client.from(tables.orders).select('id, customer_id, total_amount, order_date, product_name, quantity, quantity_unit').eq('organisation_id', orgId).order('order_date', { ascending: false }).range(0, 1999)
    ]);

    const custNameById = new Map<string, string>();
    for (const c of custRows || []) {
      custNameById.set(c.id, c.party_name);
    }

    const ordersPreview: OrderPreviewRow[] = (orderRows || []).slice(0, 50).map((o: any) => ({
      id: o.id,
      customerName: custNameById.get(o.customer_id) || 'Unknown',
      orderDate: o.order_date || '-',
      productName: o.product_name || 'Order Item',
      quantity: Number(o.quantity || 0),
      quantityUnit: o.quantity_unit || 'units',
      totalAmount: Number(o.total_amount || 0)
    }));

    const orderStatsByCust = new Map<string, { count: number; totalValue: number; lastDate: string; products: Set<string> }>();
    for (const o of orderRows || []) {
      if (!o.customer_id) continue;
      const cur = orderStatsByCust.get(o.customer_id) || { count: 0, totalValue: 0, lastDate: '', products: new Set<string>() };
      cur.count += 1;
      cur.totalValue += Number(o.total_amount || 0);
      if (o.order_date && o.order_date > cur.lastDate) cur.lastDate = o.order_date;
      if (o.product_name) cur.products.add(o.product_name);
      orderStatsByCust.set(o.customer_id, cur);
    }

    const contactByCust = new Map<string, any>();
    for (const c of contactRows || []) {
      if (!contactByCust.has(c.customer_id) || c.is_primary) {
        contactByCust.set(c.customer_id, c);
      }
    }

    const predByCust = new Map<string, any>();
    for (const p of predRows || []) {
      predByCust.set(p.customer_id, p);
    }

    const customers: CustomerHistory[] = (custRows || []).map((c: any) => {
      const contact = contactByCust.get(c.id);
      const pred = predByCust.get(c.id);
      const stats = orderStatsByCust.get(c.id);
      return {
        id: c.id,
        customerName: c.party_name,
        entityName: c.company_name || c.party_name,
        phone: contact?.phone || '',
        email: contact?.email || '',
        city: '',
        averageCycleDays: pred?.average_order_interval_days || 30,
        totalOrdersCount: stats?.count || 0,
        lifetimeValue: stats?.totalValue || 0,
        preferredProducts: stats && stats.products.size > 0
          ? Array.from(stats.products).slice(0, 3)
          : [pred?.product_data?.product_name || 'Pending prediction'],
        lastOrderDate: pred?.last_order_date || stats?.lastDate || '',
        nextPredictedDate: pred?.predicted_next_order_date || 'Run prediction',
        healthScore: pred?.trend === 'declining' ? 'at_risk' : 'healthy',
        salesRep: c.salesperson_name || pred?.assigned_salesperson || 'Unassigned'
      };
    });

    const todayMs = Date.now();
    const predictions: ReorderCycleItem[] = (predRows || []).map((p: any) => {
      const cust = (custRows || []).find((c: any) => c.id === p.customer_id);
      const contact = contactByCust.get(p.customer_id);
      const nextMs = p.predicted_next_order_date ? new Date(p.predicted_next_order_date).getTime() : todayMs;
      const daysUntil = Math.round((nextMs - todayMs) / 86400000);

      return {
        id: p.id,
        customerId: p.customer_id,
        customerName: cust?.party_name || 'Customer',
        contactPerson: contact?.contact_person || cust?.party_name || '',
        phone: contact?.phone || '',
        email: contact?.email || '',
        salesRep: p.assigned_salesperson || cust?.salesperson_name || 'Sales Rep',
        productPreference: p.product_data?.product_name || p.cadence || 'Reorder Item',
        lastOrderDate: p.last_order_date || '',
        lastOrderQuantity: `${p.last_order_quantity || 0} ${p.quantity_unit || 'units'}`,
        lastOrderValue: Number(p.last_order_quantity || 0) * Number(p.salesperson_rate || 0),
        predictedReorderDate: p.predicted_next_order_date || '',
        predictedOrderQuantity: Number(p.predicted_order_quantity || 0) || undefined,
        quantityUnit: p.quantity_unit || 'units',
        averageOrderQuantity: Number(p.average_order_quantity || 0) || undefined,
        averageOrderIntervalDays: Number(p.average_order_interval_days || 0) || undefined,
        cadence: p.cadence || '',
        trend: p.trend || 'stable',
        alertType: p.alert_type || 'upcoming',
        tier: p.tier || 'tier_1',
        aiReasoning: p.reasoning || '',
        actionMessage: p.action_message || '',
        daysUntilReorder: daysUntil,
        reorderProbability: Number(p.confidence_score || 85),
        stage: (p.pipeline_stage as any) || 'prediction_due',
        currentTouchpoint: p.reasoning || 'AI Reorder Prediction Ready',
        nextScheduledTouchpoint: p.action_message || 'Send Day 0 Outreach',
        interestCapturedNote: p.interest_notes || p.reasoning || '',
        suggestedUnitRate: Number(p.salesperson_rate || 0) || undefined
      };
    });

    const sheets: SheetConfig[] = (sheetRows || []).map((s: any) => ({
      id: s.id,
      type: (s.source_type as any) || 'custom',
      sourceKind: s.sheet_url?.startsWith('http') ? 'google_sheet' : 'excel',
      name: s.source_name,
      url: s.sheet_url?.startsWith('http') ? s.sheet_url : '',
      tabName: s.tab_name || 'Sheet1',
      description: s.description || '',
      columnDetails: Array.isArray(s.detected_columns) ? s.detected_columns.join(', ') : '',
      lastSyncedAt: s.last_synced_at ? new Date(s.last_synced_at).toLocaleString() : 'Synced in Supabase',
      status: (s.sync_status as any) || 'connected'
    }));

    return {
      customers,
      predictions,
      ordersCount: ordersCount || 0,
      ordersPreview,
      sheets
    };
  } catch {
    return null;
  }
};
