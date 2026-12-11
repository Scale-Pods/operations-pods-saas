// Browser-side data layer. All database access goes through the server (/api/crr/*),
// so no Supabase key is ever shipped to the browser.
import { explainError, type UploadIssue } from '../../shared/uploadIssues.mjs';
import {
  SheetConfig,
  TenantOrganization,
  ReorderCycleItem,
  CustomerHistory,
  OnboardingData,
  OutreachStage,
  OutreachRecord,
  Quotation
} from '../types';

/** Reads a JSON reply; a host's plain-text error page becomes a message people can act on. */
async function readJson(res: Response): Promise<any> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    if (res.status === 413 || /PAYLOAD_TOO_LARGE/i.test(text)) {
      return { success: false, error: 'This file is too large to upload. Put it in Google Sheets and connect the link instead.' };
    }
    if (res.status === 504 || /TIMEOUT/i.test(text)) {
      return { success: false, error: 'The server ran out of time. Try again, or split the data into smaller sheets.' };
    }
    return { success: false, error: `The server returned an error (${res.status}). Please try again.` };
  }
}

async function postApi<T = any>(path: string, body: unknown = {}): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const data = await readJson(res);
  if (!data?.success) throw new Error(data?.error || `Request to ${path} failed (${res.status})`);
  return data;
}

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

export interface ProvisionResult {
  success: boolean;
  mode: 'supabase_live' | 'local_fallback';
  message: string;
  tenant: TenantOrganization;
}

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
  touchpoints?: OnboardingData['touchpoints'];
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

  try {
    const res = await postApi('/api/crr/provision', { ...params, orgSlug: slug });
    const warnings: string[] = res.warnings || [];
    return {
      success: true,
      mode: 'supabase_live',
      message: [`Created ${tables.orders}, ${tables.predictions}, and ${tables.outreach} in Supabase for ${params.orgName}!`, ...warnings].join(' '),
      tenant: {
        ...baseTenant,
        id: res.orgId || baseTenant.id,
        orgSlug: res.orgSlug || slug,
        provisionedInSupabase: true
      }
    };
  } catch (err: any) {
    return {
      success: false,
      mode: 'local_fallback',
      message: err?.message || 'Failed to create the organization.',
      tenant: baseTenant
    };
  }
};

/** Throws with a readable message when the server cannot reach the database. */
export const fetchTenantRegistryFromSupabase = async (): Promise<TenantOrganization[]> => {
  const { organizations } = await postApi('/api/crr/tenants');
  return organizations.map((row: any) => {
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
};

const ingestRequest = async (params: {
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
  recordsUpserted?: number;
  columnsAdded?: number;
  warnings?: string[];
  needsConfirmation?: boolean;
  mappingWarning?: { source: string; mapping: Record<string, any>; missing: string[] };
  skippedRows?: { noCustomer: number; noDate: number; zeroQty: number };
  issues?: UploadIssue[];
}> => {
  try {
    const res = await fetch('/api/crr/ingest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    return await readJson(res);
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to reach /api/crr/ingest' };
  }
};

/**
 * Sends one sheet per request. Hosted servers limit how long a request may run and how big it
 * may be, so several files must not go up in one piece. A file with a problem does not stop
 * the others; its problem is returned in `issues`.
 */
export const triggerDirectCrrIngest = async (params: Parameters<typeof ingestRequest>[0]) => {
  const withData = params.sheets.filter(s => s.parsedRows?.length || s.fileBase64 || s.url?.startsWith('http'));
  const batches = withData.length ? withData.map(s => [s]) : [params.sheets];

  const total = {
    success: false,
    error: undefined as string | undefined,
    customersCount: 0,
    ordersUpserted: 0,
    recordsUpserted: 0,
    columnsAdded: 0,
    warnings: [] as string[],
    issues: [] as UploadIssue[],
    failedSheetIds: [] as string[],
    skippedRows: { noCustomer: 0, noDate: 0, zeroQty: 0 }
  };

  for (const batch of batches) {
    const res = await ingestRequest({ ...params, sheets: batch });
    total.issues.push(...(res.issues || []));
    if (!res.success) {
      if (!res.issues?.length) total.issues.push(explainError(batch[0]?.name || 'Your upload', res.error));
      total.failedSheetIds.push(...batch.map(s => s.id));
      total.error = res.error;
      continue;
    }
    total.success = true;
    total.customersCount = res.customersCount || total.customersCount;
    total.ordersUpserted += res.ordersUpserted || 0;
    total.recordsUpserted += res.recordsUpserted || 0;
    total.columnsAdded += res.columnsAdded || 0;
    total.warnings.push(...(res.warnings || []));
    total.skippedRows.noCustomer += res.skippedRows?.noCustomer || 0;
    total.skippedRows.noDate += res.skippedRows?.noDate || 0;
    total.skippedRows.zeroQty += res.skippedRows?.zeroQty || 0;
  }

  total.warnings = [...new Set(total.warnings)];
  return total;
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
  customersWithoutPurchases?: number;
  dataEndsOn?: string;
}> => {
  try {
    const res = await fetch('/api/crr/predict', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    return await readJson(res);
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

async function parseApiResponse<T = any>(res: Response): Promise<{ ok: boolean; status: number; data: T | null }> {
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { ok: res.ok && (data?.success !== false), status: res.status, data };
}

export const startCrrOutreach = async (params: {
  orgSlug: string;
  predictionId: string;
}): Promise<{
  success: boolean;
  stage?: OutreachStage;
  outreach?: OutreachRecord;
  error?: string;
}> => {
  try {
    const res = await fetch('/api/crr/outreach/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const { ok, status, data } = await parseApiResponse(res);
    if (!ok) {
      return { success: false, error: data?.error || `Failed to start outreach (${status})` };
    }
    return { success: true, stage: data?.stage, outreach: data?.outreach };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to reach /api/crr/outreach/start' };
  }
};

export const fetchCrrOutreach = async (params: {
  orgSlug: string;
  customerId: string;
}): Promise<{
  success: boolean;
  rows: OutreachRecord[];
  error?: string;
}> => {
  try {
    const qs = new URLSearchParams({ orgSlug: params.orgSlug, customerId: params.customerId });
    const res = await fetch(`/api/crr/outreach?${qs.toString()}`);
    const { ok, status, data } = await parseApiResponse(res);
    if (!ok) {
      return { success: false, rows: [], error: data?.error || `Failed to load outreach (${status})` };
    }
    const rows = Array.isArray(data) ? data : Array.isArray(data?.rows) ? data.rows : [];
    return { success: true, rows };
  } catch (err: any) {
    return { success: false, rows: [], error: err?.message || 'Failed to reach /api/crr/outreach' };
  }
};

export const retryCrrOutreach = async (params: {
  orgSlug: string;
  outreachId: string;
}): Promise<{
  success: boolean;
  error?: string;
}> => {
  try {
    const res = await fetch('/api/crr/outreach/retry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const { ok, status, data } = await parseApiResponse(res);
    if (!ok) {
      return { success: false, error: data?.error || `Failed to retry outreach (${status})` };
    }
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to reach /api/crr/outreach/retry' };
  }
};

export const transitionCrrPipelineStage = async (params: {
  orgSlug: string;
  predictionId: string;
  fromStage: OutreachStage;
  toStage: OutreachStage;
}): Promise<{
  success: boolean;
  status?: number;
  stage?: OutreachStage;
  error?: string;
}> => {
  try {
    const res = await fetch('/api/crr/pipeline/transition', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const { ok, status, data } = await parseApiResponse(res);
    if (!ok) {
      return { success: false, status, error: data?.error || `Failed to transition stage (${status})` };
    }
    return { success: true, status, stage: data?.stage };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to reach /api/crr/pipeline/transition' };
  }
};

export const fetchCrrQuotations = async (params: {
  orgSlug: string;
}): Promise<{
  success: boolean;
  quotations: Quotation[];
  error?: string;
}> => {
  try {
    const qs = new URLSearchParams({ orgSlug: params.orgSlug });
    const res = await fetch(`/api/crr/quotations?${qs.toString()}`);
    const { ok, status, data } = await parseApiResponse(res);
    if (!ok) {
      return { success: false, quotations: [], error: data?.error || `Failed to load quotations (${status})` };
    }
    const quotations = Array.isArray(data) ? data : Array.isArray(data?.quotations) ? data.quotations : [];
    return { success: true, quotations };
  } catch (err: any) {
    return { success: false, quotations: [], error: err?.message || 'Failed to reach /api/crr/quotations' };
  }
};

export const createCrrQuotation = async (params: {
  orgSlug: string;
  predictionId: string;
  unitRate: number;
  validityDays: number;
  channel: 'whatsapp' | 'email' | 'both';
}): Promise<{
  success: boolean;
  quotation?: Quotation;
  stage?: OutreachStage;
  error?: string;
}> => {
  try {
    const res = await fetch('/api/crr/quotations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
    const { ok, status, data } = await parseApiResponse(res);
    if (!ok) {
      return { success: false, error: data?.error || `Failed to create quotation (${status})` };
    }
    const quotation: Quotation | undefined = data?.quotation || (data?.id && data?.quoteNumber ? data : undefined);
    return { success: true, quotation, stage: data?.stage };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to reach /api/crr/quotations' };
  }
};

export const sendCrrQuotation = async (params: {
  orgSlug: string;
  quotationId: string;
  channel: 'whatsapp' | 'email' | 'both';
}): Promise<{
  success: boolean;
  deliveryStatus?: string;
  error?: string;
}> => {
  try {
    const res = await fetch(`/api/crr/quotations/${encodeURIComponent(params.quotationId)}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orgSlug: params.orgSlug, channel: params.channel })
    });
    const { ok, status, data } = await parseApiResponse(res);
    if (!ok) {
      return { success: false, error: data?.error || `Failed to send quotation (${status})` };
    }
    return { success: true, deliveryStatus: data?.deliveryStatus };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to send quotation' };
  }
};

export const acceptCrrQuotation = async (params: {
  orgSlug: string;
  quotationId: string;
  acceptedBy: string;
  poReference?: string;
}): Promise<{
  success: boolean;
  quotation?: Quotation;
  predictionStage?: OutreachStage;
  error?: string;
}> => {
  try {
    const res = await fetch(`/api/crr/quotations/${encodeURIComponent(params.quotationId)}/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orgSlug: params.orgSlug,
        acceptedBy: params.acceptedBy,
        ...(params.poReference ? { poReference: params.poReference } : {})
      })
    });
    const { ok, status, data } = await parseApiResponse(res);
    if (!ok) {
      return { success: false, error: data?.error || `Failed to accept quotation (${status})` };
    }
    return { success: true, quotation: data?.quotation, predictionStage: data?.predictionStage };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to accept quotation' };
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
  if (!orgId || !String(orgId).match(/^[0-9a-f-]{36}$/i)) return null;

  try {
    const {
      customers: custRows,
      contacts: contactRows,
      predictions: predRows,
      orders: allOrderRows,
      sheets: sheetRows,
      ordersCount
    } = await postApi('/api/crr/dashboard', { orgId, orgSlug: sanitizeOrgSlug(orgSlug) });

    const orderValue = (o: any) => Number(o.total_amount || 0) || Number(o.quantity || 0) * Number(o.unit_price || 0);

    const custNameById = new Map<string, string>();
    for (const c of custRows || []) {
      custNameById.set(c.id, c.party_name);
    }

    const ordersPreview: OrderPreviewRow[] = allOrderRows.map((o: any) => ({
      id: o.id,
      customerName: custNameById.get(o.customer_id) || 'Unknown',
      orderDate: o.order_date || '-',
      productName: o.product_name || 'Order Item',
      quantity: Number(o.quantity || 0),
      quantityUnit: o.quantity_unit || 'units',
      totalAmount: orderValue(o)
    }));

    const orderStatsByCust = new Map<
      string,
      { count: number; totalValue: number; totalQty: number; unit: string; lastDate: string; lastValue: number; hasMoney: boolean; products: Set<string> }
    >();
    for (const o of allOrderRows) {
      if (!o.customer_id) continue;
      const cur = orderStatsByCust.get(o.customer_id) || {
        count: 0,
        totalValue: 0,
        totalQty: 0,
        unit: '',
        lastDate: '',
        lastValue: 0,
        hasMoney: false,
        products: new Set<string>()
      };
      // Rows without a date are customers listed with no purchases, not orders
      if (o.order_date) cur.count += 1;
      const value = orderValue(o);
      cur.totalValue += value;
      if (value > 0 || Number(o.unit_price || 0) > 0) cur.hasMoney = true;
      cur.totalQty += Number(o.quantity || 0);
      const u = String(o.quantity_unit || '').trim();
      if (u && (!cur.unit || cur.unit.toLowerCase() === 'units')) {
        cur.unit = u;
      }
      if (o.order_date && o.order_date > cur.lastDate) {
        cur.lastDate = o.order_date;
        cur.lastValue = value;
      } else if (o.order_date && o.order_date === cur.lastDate) {
        cur.lastValue += value;
      }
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
        totalOrderedQuantity: Number((stats?.totalQty || 0).toFixed(2)),
        quantityUnit: pred?.quantity_unit || stats?.unit || 'units',
        preferredProducts: stats && stats.products.size > 0
          ? Array.from(stats.products).slice(0, 3)
          : [pred?.product_data?.product_name || 'Pending prediction'],
        lastOrderDate: pred?.last_order_date || stats?.lastDate || '',
        nextPredictedDate: pred?.predicted_next_order_date || (stats?.count ? 'Run prediction' : 'No purchases yet'),
        healthScore:
          pred?.alert_type === 'dormant_winback'
            ? 'dormant'
            : pred?.trend === 'declining' || pred?.alert_type === 'overdue'
            ? 'at_risk'
            : 'healthy',
        salesRep: c.salesperson_name || pred?.assigned_salesperson || 'Unassigned'
      };
    });

    const todayMs = Date.parse(new Date().toISOString().slice(0, 10));
    const custById = new Map<string, any>((custRows || []).map((c: any) => [c.id, c]));
    const predictions: ReorderCycleItem[] = (predRows || []).map((p: any) => {
      const cust = custById.get(p.customer_id);
      const contact = contactByCust.get(p.customer_id);
      const nextMs = p.predicted_next_order_date ? Date.parse(p.predicted_next_order_date) : todayMs;
      const daysUntil = Math.round((nextMs - todayMs) / 86400000);
      // Money is shown only if the customer's own orders contain it, never from stored guesses
      const stats = orderStatsByCust.get(p.customer_id);
      const hasMoney = Boolean(stats?.hasMoney);
      const rate = hasMoney ? Number(p.salesperson_rate || 0) : 0;
      const storedValue = Number(p.custom_fields?.predicted_value || 0);
      const predictedValue = hasMoney
        ? storedValue || rate * Number(p.predicted_order_quantity || 0) || undefined
        : undefined;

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
        lastOrderValue: hasMoney ? stats?.lastValue || 0 : 0,
        hasMoney,
        predictedValue,
        daysSinceLastOrder: p.custom_fields?.days_since_last_order,
        lowConfidence: Boolean(p.custom_fields?.low_confidence),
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
        reorderProbability: Number(p.confidence_score || 0),
        stage: (p.pipeline_stage as any) || 'prediction_due',
        currentTouchpoint: p.reasoning || '',
        nextScheduledTouchpoint: p.action_message || '',
        interestCapturedNote: p.interest_notes || p.reasoning || '',
        suggestedUnitRate: rate || undefined,
        currency: p.rate_currency || undefined
      };
    });

    const sheets: SheetConfig[] = (sheetRows || []).map((s: any) => ({
      id: s.id,
      type: s.sheet_purpose === 'orders' ? 'previous_orders' : s.sheet_purpose === 'contacts' ? 'customer_contacts' : 'custom',
      sourceKind: s.source_type === 'google_sheets' ? 'google_sheet' : s.source_type === 'csv' ? 'csv' : 'excel',
      name: s.source_name,
      url: s.sheet_url?.startsWith('http') ? s.sheet_url : '',
      tabName: s.tab_name || 'Sheet1',
      description: s.description || '',
      columnDetails: Array.isArray(s.detected_columns) ? s.detected_columns.join(', ') : '',
      lastSyncedAt: s.last_synced_at ? new Date(s.last_synced_at).toLocaleString() : 'Synced in Supabase',
      status: s.sync_status === 'success' ? 'connected' : s.sync_status === 'failed' ? 'error' : 'pending'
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
