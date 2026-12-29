import { createClient } from '@supabase/supabase-js';

const COOKIE_ACCESS = 'op_admin_access_token';
const COOKIE_REFRESH = 'op_admin_refresh_token';
const SAFE_SLUG_RE = /^[a-z0-9_]{2,32}$/;

function getEnvConfig() {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const anthropicKey = (process.env.ANTHROPIC_API_KEY || '').trim();

  // Guard against accidentally treating a service_role JWT as an anon key
  const isAnonKeyServiceRole = decodeJwtRole(anonKey) === 'service_role';

  return {
    supabaseUrl,
    serviceRoleKey,
    anonKey: isAnonKeyServiceRole ? '' : anonKey,
    isAnonKeyServiceRole,
    anthropicKey
  };
}

function decodeJwtRole(token) {
  if (!token || typeof token !== 'string') return '';
  const parts = token.split('.');
  if (parts.length !== 3) return '';
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return String(payload?.role || '');
  } catch {
    return '';
  }
}

const noopRealtimeTransport =
  typeof globalThis.WebSocket === 'function'
    ? undefined
    : class NoopWebSocket {
        close() {}
        send() {}
      };

function getClientOptions() {
  return {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(noopRealtimeTransport ? { realtime: { transport: noopRealtimeTransport } } : {})
  };
}

function getServiceClient() {
  const { supabaseUrl, serviceRoleKey } = getEnvConfig();
  if (!supabaseUrl || !serviceRoleKey) return null;
  return createClient(supabaseUrl, serviceRoleKey, getClientOptions());
}

function getAuthClient() {
  const { supabaseUrl, anonKey } = getEnvConfig();
  if (!supabaseUrl || !anonKey) return null;
  return createClient(supabaseUrl, anonKey, getClientOptions());
}

function parseCookies(req) {
  const raw = req.headers?.cookie || '';
  const map = {};
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map[key] = decodeURIComponent(val);
  }
  return map;
}

function setSessionCookies(res, session) {
  const maxAge = Number(session?.expires_in || 3600);
  const cookies = [
    `${COOKIE_ACCESS}=${encodeURIComponent(session.access_token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}`,
    `${COOKIE_REFRESH}=${encodeURIComponent(session.refresh_token || '')}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${60 * 60 * 24 * 7}`
  ];
  res.setHeader('Set-Cookie', cookies);
}

function clearSessionCookies(res) {
  res.setHeader('Set-Cookie', [
    `${COOKIE_ACCESS}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`,
    `${COOKIE_REFRESH}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`
  ]);
}

function sendJson(res, statusCode, body) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
  // Hosted functions may have parsed the body already
  if (req.body !== undefined) {
    const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : req.body;
    if (typeof raw !== 'string') return Promise.resolve(raw || {});
    try {
      return Promise.resolve(raw ? JSON.parse(raw) : {});
    } catch {
      return Promise.reject(new Error('Invalid JSON payload'));
    }
  }
  return new Promise((resolve, reject) => {
    let body = '';
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      body += chunk;
      if (body.length > maxBytes) {
        settled = true;
        reject(new Error('Request body too large'));
      }
    });
    req.on('end', () => {
      if (settled) return;
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

function isMissingTableError(err) {
  if (!err) return false;
  const msg = String(err.message || err.details || '').toLowerCase();
  const code = String(err.code || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

function sanitizeSafeSlug(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return SAFE_SLUG_RE.test(cleaned) ? cleaned : '';
}

function sanitizeUrlForDisplay(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    // Strip query parameters & embedded credentials to avoid leaking webhook tokens or keys
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return '[invalid-url]';
  }
}

async function verifyPlatformAdminUser(serviceClient, authUser) {
  if (!authUser?.id) {
    return { ok: false, code: 'UNAUTHENTICATED', message: 'User session invalid.' };
  }

  // Method 1: Server-controlled Supabase Auth app_metadata role (never user_metadata)
  const appMetaRole = authUser.app_metadata?.platform_role;
  if (appMetaRole === 'platform_admin' || appMetaRole === 'super_admin') {
    return {
      ok: true,
      admin: {
        id: authUser.id,
        email: authUser.email || '',
        role: appMetaRole,
        fullName: authUser.user_metadata?.full_name || '',
        verifiedVia: 'supabase_app_metadata'
      }
    };
  }

  // Method 2: Dedicated platform_admins table
  const { data: adminRow, error } = await serviceClient
    .from('platform_admins')
    .select('id, user_id, email, full_name, role, is_active')
    .eq('user_id', authUser.id)
    .eq('is_active', true)
    .maybeSingle();

  if (error) {
    if (isMissingTableError(error)) {
      return {
        ok: false,
        status: 503,
        code: 'PLATFORM_ADMINS_TABLE_MISSING',
        message:
          'platform_admins table is not provisioned in Supabase and user lacks app_metadata.platform_role. Run supabase_platform_admin_setup.sql first.'
      };
    }
    return {
      ok: false,
      status: 500,
      code: 'ADMIN_VERIFY_ERROR',
      message: error.message
    };
  }

  if (!adminRow) {
    return {
      ok: false,
      status: 403,
      code: 'NOT_PLATFORM_ADMIN',
      message: 'Authenticated account does not have platform-admin authorization.'
    };
  }

  return {
    ok: true,
    admin: {
      id: authUser.id,
      email: adminRow.email || authUser.email || '',
      role: adminRow.role || 'platform_admin',
      fullName: adminRow.full_name || '',
      verifiedVia: 'platform_admins_table'
    }
  };
}

async function resolveAdminSession(req, res) {
  const env = getEnvConfig();
  if (!env.supabaseUrl || !env.serviceRoleKey) {
    return {
      ok: false,
      status: 503,
      code: 'BACKEND_ENV_MISSING',
      message:
        'Server environment is missing SUPABASE_URL and/or SUPABASE_SERVICE_ROLE_KEY. Configure them in .env on the server (never as VITE_ keys).'
    };
  }

  const serviceClient = getServiceClient();
  const cookies = parseCookies(req);
  const authHeader = req.headers?.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  let accessToken = bearerToken || cookies[COOKIE_ACCESS] || '';
  const refreshToken = cookies[COOKIE_REFRESH] || '';

  if (!accessToken && !refreshToken) {
    return { ok: false, status: 401, code: 'UNAUTHENTICATED', message: 'Administrator sign-in required.' };
  }

  let authUser = null;

  if (accessToken) {
    const { data, error } = await serviceClient.auth.getUser(accessToken);
    if (!error && data?.user) {
      authUser = data.user;
    }
  }

  if (!authUser && refreshToken) {
    const authClient = getAuthClient();
    if (authClient) {
      const { data: refreshed, error: refreshErr } = await authClient.auth.refreshSession({
        refresh_token: refreshToken
      });
      if (!refreshErr && refreshed?.session?.user) {
        authUser = refreshed.session.user;
        setSessionCookies(res, refreshed.session);
      }
    }
  }

  if (!authUser) {
    clearSessionCookies(res);
    return { ok: false, status: 401, code: 'SESSION_EXPIRED', message: 'Session expired. Please sign in again.' };
  }

  const verified = await verifyPlatformAdminUser(serviceClient, authUser);
  if (!verified.ok) {
    return {
      ok: false,
      status: verified.status || 403,
      code: verified.code,
      message: verified.message,
      userEmail: authUser.email || ''
    };
  }

  return {
    ok: true,
    serviceClient,
    admin: verified.admin
  };
}

async function tryWriteAuditLog(serviceClient, entry) {
  try {
    await serviceClient.from('platform_activity_logs').insert({
      actor_user_id: entry.actorUserId || null,
      actor_email: entry.actorEmail || '',
      action: entry.action,
      target_type: entry.targetType || '',
      target_id: entry.targetId || '',
      organisation_id: entry.organisationId || null,
      result: entry.result || 'success',
      details: entry.details || {}
    });
  } catch {
    // Ignore if platform_activity_logs table is not yet provisioned
  }
}

async function fetchOrganizationsSafe(serviceClient) {
  const { data, error } = await serviceClient
    .from('crr_organizations')
    .select('*')
    .order('created_at', { ascending: false });
  if (error) throw new Error(`crr_organizations: ${error.message}`);
  return data || [];
}

function getTrustedOrgTables(org) {
  const slugFromSettings = sanitizeSafeSlug(org?.settings?.org_slug || '');
  const slugFromName = sanitizeSafeSlug(org?.organization_name || '');
  const slug = slugFromSettings || slugFromName;
  const configuredTables = org?.settings?.tables || {};

  const validateTableName = (candidate, suffix) => {
    if (typeof candidate === 'string' && new RegExp(`^org_[a-z0-9_]{2,32}_${suffix}$`).test(candidate)) {
      return candidate;
    }
    return slug ? `org_${slug}_${suffix}` : '';
  };

  return {
    slug,
    orders: validateTableName(configuredTables.orders, 'orders'),
    predictions: validateTableName(configuredTables.predictions, 'predictions'),
    outreach: validateTableName(configuredTables.outreach, 'outreach')
  };
}

/**
 * Transparent multi-org operational data collector.
 * Queries dynamic org_<slug>_<kind> tables configured per organization AND checks shared crr_<kind> tables,
 * tagging every record with `_sourceTable` and deduplicating by `id` without silent switching.
 */
async function collectOperationalRecords(serviceClient, orgs, kind) {
  const sharedTable = `crr_${kind}`;
  const records = [];
  const seenIds = new Set();
  const tableStatusByOrg = new Map();
  const orgById = new Map(orgs.map((o) => [o.id, o]));

  // 1. Check per-org dynamic tables
  await Promise.all(
    orgs.map(async (org) => {
      const tables = getTrustedOrgTables(org);
      const tblName = tables[kind];
      if (!tblName) {
        tableStatusByOrg.set(org.id, { table: null, exists: false, count: 0 });
        return;
      }

      const { data, error } = await serviceClient
        .from(tblName)
        .select('*')
        .order('created_at', { ascending: false })
        .range(0, 1999);

      if (error) {
        if (isMissingTableError(error)) {
          tableStatusByOrg.set(org.id, { table: tblName, exists: false, count: 0 });
        } else {
          tableStatusByOrg.set(org.id, { table: tblName, exists: true, count: 0, error: error.message });
        }
        return;
      }

      const rows = data || [];
      tableStatusByOrg.set(org.id, { table: tblName, exists: true, count: rows.length });
      for (const row of rows) {
        const key = `${tblName}:${row.id}`;
        if (seenIds.has(key)) continue;
        seenIds.add(key);
        const ownerOrg = orgById.get(row.organisation_id) || org;
        records.push({
          ...row,
          organisation_id: row.organisation_id || ownerOrg.id,
          _orgName: ownerOrg.organization_name,
          _orgSlug: tables.slug,
          _sourceTable: tblName
        });
      }
    })
  );

  // 2. Also check shared crr_<kind> table if present in database
  let sharedTableExists = false;
  let sharedTableError = null;
  const { data: sharedRows, error: sharedErr } = await serviceClient
    .from(sharedTable)
    .select('*')
    .order('created_at', { ascending: false })
    .range(0, 1999);

  if (sharedErr) {
    if (!isMissingTableError(sharedErr)) {
      sharedTableError = sharedErr.message;
    }
  } else {
    sharedTableExists = true;
    for (const row of sharedRows || []) {
      if (records.some((r) => r.id === row.id)) continue;
      const ownerOrg = orgById.get(row.organisation_id);
      const slug = ownerOrg ? getTrustedOrgTables(ownerOrg).slug : '';
      records.push({
        ...row,
        _orgName: ownerOrg?.organization_name || 'Unassigned Organization',
        _orgSlug: slug,
        _sourceTable: sharedTable
      });
    }
  }

  return {
    records,
    tableStatusByOrg,
    sharedTable,
    sharedTableExists,
    sharedTableError
  };
}

async function handleLogin(req, res) {
  const env = getEnvConfig();
  if (!env.supabaseUrl || !env.serviceRoleKey) {
    return sendJson(res, 503, {
      success: false,
      code: 'BACKEND_ENV_MISSING',
      error: 'Server requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.'
    });
  }

  let payload;
  try {
    payload = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, 400, { success: false, error: err.message });
  }

  const email = String(payload?.email || '').trim();
  const password = String(payload?.password || '');
  if (!email || !password) {
    return sendJson(res, 400, { success: false, error: 'Email and password are required.' });
  }

  const authClient = getAuthClient();
  const serviceClient = getServiceClient();
  if (!serviceClient) {
    return sendJson(res, 503, {
      success: false,
      code: 'BACKEND_ENV_MISSING',
      error: 'Server requires SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env.'
    });
  }
  if (!authClient) {
    return sendJson(res, 503, {
      success: false,
      code: 'ANON_KEY_MISSING_OR_INVALID',
      error:
        env.isAnonKeyServiceRole
          ? 'VITE_SUPABASE_ANON_KEY / SUPABASE_ANON_KEY is set to a service_role JWT. Configure the public anon key in .env.'
          : 'Server requires SUPABASE_ANON_KEY or VITE_SUPABASE_ANON_KEY in .env.'
    });
  }
  const { data, error } = await authClient.auth.signInWithPassword({ email, password });

  if (error || !data?.session || !data?.user) {
    await tryWriteAuditLog(serviceClient, {
      actorEmail: email,
      action: 'admin_login',
      result: 'failure',
      details: { reason: error?.message || 'Invalid credentials' }
    });
    return sendJson(res, 401, {
      success: false,
      code: 'INVALID_CREDENTIALS',
      error: error?.message || 'Invalid administrator email or password.'
    });
  }

  const verified = await verifyPlatformAdminUser(serviceClient, data.user);
  if (!verified.ok) {
    await tryWriteAuditLog(serviceClient, {
      actorUserId: data.user.id,
      actorEmail: data.user.email || email,
      action: 'admin_login',
      result: 'denied',
      details: { code: verified.code, reason: verified.message }
    });
    return sendJson(res, verified.status || 403, {
      success: false,
      code: verified.code,
      error: verified.message
    });
  }

  setSessionCookies(res, data.session);
  await tryWriteAuditLog(serviceClient, {
    actorUserId: data.user.id,
    actorEmail: verified.admin.email,
    action: 'admin_login',
    result: 'success',
    details: { verifiedVia: verified.admin.verifiedVia }
  });

  return sendJson(res, 200, {
    success: true,
    admin: verified.admin
  });
}

async function handleOverview(serviceClient, res) {
  const orgs = await fetchOrganizationsSafe(serviceClient);
  const orgById = new Map(orgs.map((o) => [o.id, o]));

  const [
    { data: members, error: memErr },
    { data: customers, error: custErr },
    { data: contacts, error: contErr },
    { data: sheets, error: sheetErr },
    ordersAgg,
    predictionsAgg,
    outreachAgg,
    authUsersRes,
    quotationsRes
  ] = await Promise.all([
    serviceClient.from('crr_organization_members').select('*'),
    serviceClient.from('crr_customers').select('*').order('created_at', { ascending: false }),
    serviceClient.from('crr_contacts').select('*'),
    serviceClient.from('crr_sheets_config').select('*').order('created_at', { ascending: false }),
    collectOperationalRecords(serviceClient, orgs, 'orders'),
    collectOperationalRecords(serviceClient, orgs, 'predictions'),
    collectOperationalRecords(serviceClient, orgs, 'outreach'),
    serviceClient.auth.admin.listUsers({ perPage: 1000 }),
    serviceClient.from('crr_quotations').select('*', { count: 'exact' }).limit(1)
  ]);

  const authUsers = authUsersRes?.data?.users || [];
  const quotationsAvailable = !quotationsRes.error;
  const totalQuotations = quotationsAvailable ? quotationsRes.count ?? 0 : null;

  const todayIso = new Date().toISOString().split('T')[0];
  const predDist = { active: 0, upcoming: 0, overdue: 0, inactive: 0, byStage: {} };

  for (const p of predictionsAgg.records) {
    const stage = p.pipeline_stage || 'unknown';
    predDist.byStage[stage] = (predDist.byStage[stage] || 0) + 1;
    const status = String(p.prediction_status || '').toLowerCase();
    if (status && status !== 'active') {
      predDist.inactive += 1;
    } else {
      predDist.active += 1;
      if (p.predicted_next_order_date) {
        if (p.predicted_next_order_date < todayIso) predDist.overdue += 1;
        else predDist.upcoming += 1;
      }
    }
  }

  const outreachSummary = { byStatus: {}, byChannel: {}, stopCount: 0 };
  for (const o of outreachAgg.records) {
    const st = o.outreach_status || 'unknown';
    const ch = o.channel || 'unknown';
    outreachSummary.byStatus[st] = (outreachSummary.byStatus[st] || 0) + 1;
    outreachSummary.byChannel[ch] = (outreachSummary.byChannel[ch] || 0) + 1;
    if (o.stop_outreach) outreachSummary.stopCount += 1;
  }

  const custById = new Map((customers || []).map((c) => [c.id, c]));

  const upcomingPredictions = predictionsAgg.records
    .filter((p) => p.predicted_next_order_date)
    .sort((a, b) => String(a.predicted_next_order_date).localeCompare(String(b.predicted_next_order_date)))
    .slice(0, 8)
    .map((p) => ({
      id: p.id,
      organisation_id: p.organisation_id,
      organization_name: p._orgName,
      customer_id: p.customer_id,
      customer_name: custById.get(p.customer_id)?.party_name || 'Unknown Customer',
      predicted_next_order_date: p.predicted_next_order_date,
      predicted_order_quantity: p.predicted_order_quantity,
      quantity_unit: p.quantity_unit,
      confidence_score: p.confidence_score,
      pipeline_stage: p.pipeline_stage,
      prediction_status: p.prediction_status,
      _sourceTable: p._sourceTable
    }));

  const orgSummaries = orgs.map((org) => {
    const orgId = org.id;
    const custCount = (customers || []).filter((c) => c.organisation_id === orgId).length;
    const memberCount = (members || []).filter((m) => m.organisation_id === orgId).length;
    const orderStatus = ordersAgg.tableStatusByOrg.get(orgId);
    const predStatus = predictionsAgg.tableStatusByOrg.get(orgId);
    const outStatus = outreachAgg.tableStatusByOrg.get(orgId);
    const orderCount = ordersAgg.records.filter((r) => r.organisation_id === orgId).length;
    const predCount = predictionsAgg.records.filter((r) => r.organisation_id === orgId).length;
    const outCount = outreachAgg.records.filter((r) => r.organisation_id === orgId).length;

    return {
      id: org.id,
      organization_name: org.organization_name,
      org_slug: getTrustedOrgTables(org).slug,
      industry_vertical: org.industry_vertical || '',
      currency: org.currency || 'USD',
      created_at: org.created_at,
      membersCount: memberCount,
      customersCount: custCount,
      ordersCount: orderCount,
      predictionsCount: predCount,
      outreachCount: outCount,
      dynamicTablesReady: Boolean(orderStatus?.exists || predStatus?.exists || outStatus?.exists)
    };
  });

  return sendJson(res, 200, {
    success: true,
    metrics: {
      totalOrganizations: orgs.length,
      totalUsers: authUsersRes?.error ? null : authUsers.length,
      totalMemberships: memErr ? null : (members || []).length,
      totalCustomers: custErr ? null : (customers || []).length,
      totalContacts: contErr ? null : (contacts || []).length,
      totalOrders: ordersAgg.records.length,
      totalPredictions: predictionsAgg.records.length,
      totalOutreach: outreachAgg.records.length,
      totalQuotations,
      quotationsSchemaVerified: false,
      quotationsError: quotationsRes.error ? quotationsRes.error.message : null
    },
    recentOrganizations: orgs.slice(0, 5),
    recentCustomers: (customers || []).slice(0, 6).map((c) => ({
      ...c,
      _orgName: orgById.get(c.organisation_id)?.organization_name || 'Unknown'
    })),
    recentOrders: ordersAgg.records.slice(0, 8).map((o) => ({
      ...o,
      _customerName: custById.get(o.customer_id)?.party_name || 'Unknown'
    })),
    upcomingPredictions,
    predictionStatusDistribution: predDist,
    outreachSummary,
    recentImports: (sheets || []).slice(0, 6).map((s) => ({
      id: s.id,
      organisation_id: s.organisation_id,
      organization_name: orgById.get(s.organisation_id)?.organization_name || 'Unknown',
      source_name: s.source_name,
      source_type: s.source_type,
      sheet_purpose: s.sheet_purpose,
      sync_status: s.sync_status,
      mapping_status: s.mapping_status,
      last_synced_at: s.last_synced_at,
      created_at: s.created_at
    })),
    organizationSummaries: orgSummaries,
    warnings: [
      memErr ? `crr_organization_members: ${memErr.message}` : null,
      custErr ? `crr_customers: ${custErr.message}` : null,
      contErr ? `crr_contacts: ${contErr.message}` : null,
      sheetErr ? `crr_sheets_config: ${sheetErr.message}` : null,
      authUsersRes?.error ? `auth.users: ${authUsersRes.error.message}` : null
    ].filter(Boolean)
  });
}

async function handleOrganizations(serviceClient, res) {
  const orgs = await fetchOrganizationsSafe(serviceClient);
  const [{ data: members }, { data: customers }, ordersAgg, predictionsAgg, outreachAgg] = await Promise.all([
    serviceClient.from('crr_organization_members').select('organisation_id'),
    serviceClient.from('crr_customers').select('organisation_id'),
    collectOperationalRecords(serviceClient, orgs, 'orders'),
    collectOperationalRecords(serviceClient, orgs, 'predictions'),
    collectOperationalRecords(serviceClient, orgs, 'outreach')
  ]);

  const enriched = orgs.map((org) => {
    const tables = getTrustedOrgTables(org);
    const oStat = ordersAgg.tableStatusByOrg.get(org.id);
    const pStat = predictionsAgg.tableStatusByOrg.get(org.id);
    const outStat = outreachAgg.tableStatusByOrg.get(org.id);
    const sanitizedSettings = org.settings
      ? {
          ...org.settings,
          n8n_webhook_url: org.settings.n8n_webhook_url
            ? sanitizeUrlForDisplay(org.settings.n8n_webhook_url)
            : ''
        }
      : {};

    return {
      ...org,
      settings: sanitizedSettings,
      _orgSlug: tables.slug,
      _tables: {
        orders: oStat || { table: tables.orders, exists: false, count: 0 },
        predictions: pStat || { table: tables.predictions, exists: false, count: 0 },
        outreach: outStat || { table: tables.outreach, exists: false, count: 0 }
      },
      _counts: {
        members: (members || []).filter((m) => m.organisation_id === org.id).length,
        customers: (customers || []).filter((c) => c.organisation_id === org.id).length,
        orders: ordersAgg.records.filter((r) => r.organisation_id === org.id).length,
        predictions: predictionsAgg.records.filter((r) => r.organisation_id === org.id).length,
        outreach: outreachAgg.records.filter((r) => r.organisation_id === org.id).length
      }
    };
  });

  return sendJson(res, 200, { success: true, organizations: enriched });
}

async function handleUpdateOrganization(serviceClient, admin, orgId, req, res) {
  if (!/^[0-9a-f-]{36}$/i.test(orgId)) {
    return sendJson(res, 400, { success: false, error: 'Invalid organization UUID.' });
  }
  const body = await readJsonBody(req);
  const allowedFields = [
    'organization_name',
    'legal_entity_name',
    'industry_vertical',
    'currency',
    'prediction_window_days',
    'salesperson_notification_contact',
    'timezone'
  ];

  const updates = { updated_at: new Date().toISOString() };
  for (const key of allowedFields) {
    if (body[key] !== undefined) {
      if (key === 'prediction_window_days') {
        const num = Number(body[key]);
        if (!Number.isFinite(num) || num < 1 || num > 365) {
          return sendJson(res, 400, { success: false, error: 'prediction_window_days must be between 1 and 365.' });
        }
        updates[key] = Math.round(num);
      } else {
        updates[key] = String(body[key] ?? '').trim();
      }
    }
  }

  const { data, error } = await serviceClient
    .from('crr_organizations')
    .update(updates)
    .eq('id', orgId)
    .select('*')
    .single();

  if (error) {
    return sendJson(res, 400, { success: false, error: error.message });
  }

  await tryWriteAuditLog(serviceClient, {
    actorUserId: admin.id,
    actorEmail: admin.email,
    action: 'update_organization',
    targetType: 'crr_organizations',
    targetId: orgId,
    organisationId: orgId,
    result: 'success',
    details: { updatedFields: Object.keys(updates) }
  });

  return sendJson(res, 200, { success: true, organization: data });
}

async function handleUsers(serviceClient, res) {
  const [orgs, { data: memberships, error: memErr }, authUsersRes, adminsRes] = await Promise.all([
    fetchOrganizationsSafe(serviceClient),
    serviceClient.from('crr_organization_members').select('*').order('created_at', { ascending: false }),
    serviceClient.auth.admin.listUsers({ perPage: 1000 }),
    serviceClient.from('platform_admins').select('id, user_id, email, full_name, role, is_active, created_at')
  ]);

  const orgById = new Map(orgs.map((o) => [o.id, o]));
  const authUsers = authUsersRes?.data?.users || [];
  const authById = new Map(authUsers.map((u) => [u.id, u]));
  const adminTableExists = !adminsRes.error || !isMissingTableError(adminsRes.error);
  const adminByUserId = new Map((adminsRes.data || []).map((a) => [a.user_id, a]));

  const safeUsers = authUsers.map((u) => {
    const userMemberships = (memberships || [])
      .filter((m) => m.user_id === u.id)
      .map((m) => ({
        organisation_id: m.organisation_id,
        organization_name: orgById.get(m.organisation_id)?.organization_name || 'Unknown Organization',
        role: m.role,
        created_at: m.created_at
      }));
    const pa = adminByUserId.get(u.id);
    const metaRole = u.app_metadata?.platform_role || null;

    return {
      id: u.id,
      email: u.email || '',
      created_at: u.created_at,
      last_sign_in_at: u.last_sign_in_at,
      email_confirmed_at: u.email_confirmed_at,
      platform_admin: Boolean(
        (pa && pa.is_active) || metaRole === 'platform_admin' || metaRole === 'super_admin'
      ),
      platform_role: pa?.role || metaRole || null,
      memberships: userMemberships
    };
  });

  const enrichedMemberships = (memberships || []).map((m) => {
    const u = authById.get(m.user_id);
    const org = orgById.get(m.organisation_id);
    return {
      organisation_id: m.organisation_id,
      organization_name: org?.organization_name || 'Unknown Organization',
      industry_vertical: org?.industry_vertical || '',
      user_id: m.user_id,
      user_email: u?.email || null,
      role: m.role,
      created_at: m.created_at
    };
  });

  return sendJson(res, 200, {
    success: true,
    users: safeUsers,
    memberships: enrichedMemberships,
    platformAdminsTableExists: adminTableExists,
    platformAdmins: adminsRes.data || [],
    warnings: [
      memErr ? `crr_organization_members: ${memErr.message}` : null,
      authUsersRes?.error ? `auth.users lookup unavailable: ${authUsersRes.error.message}` : null,
      !adminTableExists ? 'platform_admins table not yet created in Supabase.' : null
    ].filter(Boolean)
  });
}

async function handleCustomers(serviceClient, res) {
  const [orgs, { data: customers, error: custErr }, { data: contacts, error: contErr }] = await Promise.all([
    fetchOrganizationsSafe(serviceClient),
    serviceClient.from('crr_customers').select('*').order('created_at', { ascending: false }).range(0, 4999),
    serviceClient.from('crr_contacts').select('*').order('is_primary', { ascending: false }).range(0, 4999)
  ]);

  if (custErr) return sendJson(res, 500, { success: false, error: custErr.message });
  const orgById = new Map(orgs.map((o) => [o.id, o]));
  const contactsByCustomer = new Map();

  for (const c of contacts || []) {
    if (!contactsByCustomer.has(c.customer_id)) contactsByCustomer.set(c.customer_id, []);
    contactsByCustomer.get(c.customer_id).push(c);
  }

  const enrichedCustomers = (customers || []).map((c) => ({
    ...c,
    _orgName: orgById.get(c.organisation_id)?.organization_name || 'Unknown Organization',
    _orgSlug: orgById.get(c.organisation_id) ? getTrustedOrgTables(orgById.get(c.organisation_id)).slug : '',
    contacts: contactsByCustomer.get(c.id) || []
  }));

  const custById = new Map((customers || []).map((c) => [c.id, c]));
  const enrichedContacts = (contacts || []).map((ct) => ({
    ...ct,
    _customerName: custById.get(ct.customer_id)?.party_name || 'Unknown Customer',
    _orgName: orgById.get(ct.organisation_id)?.organization_name || 'Unknown Organization'
  }));

  return sendJson(res, 200, {
    success: true,
    organizations: orgs.map((o) => ({ id: o.id, organization_name: o.organization_name })),
    customers: enrichedCustomers,
    contacts: enrichedContacts,
    warnings: contErr ? [`crr_contacts: ${contErr.message}`] : []
  });
}

async function handleOrders(serviceClient, res) {
  const [orgs, { data: customers }, ordersAgg] = await Promise.all([
    fetchOrganizationsSafe(serviceClient),
    serviceClient.from('crr_customers').select('id, party_name, company_name').range(0, 4999),
    collectOperationalRecords(serviceClient, await fetchOrganizationsSafe(serviceClient), 'orders')
  ]);

  const custById = new Map((customers || []).map((c) => [c.id, c]));
  const orders = ordersAgg.records.map((o) => ({
    ...o,
    _customerName: custById.get(o.customer_id)?.party_name || 'Unknown Customer'
  }));

  return sendJson(res, 200, {
    success: true,
    organizations: orgs.map((o) => ({ id: o.id, organization_name: o.organization_name })),
    orders,
    sharedTableExists: ordersAgg.sharedTableExists
  });
}

async function handlePredictions(serviceClient, res) {
  const orgs = await fetchOrganizationsSafe(serviceClient);
  const [{ data: customers }, predAgg] = await Promise.all([
    serviceClient.from('crr_customers').select('id, party_name, salesperson_name').range(0, 4999),
    collectOperationalRecords(serviceClient, orgs, 'predictions')
  ]);

  const custById = new Map((customers || []).map((c) => [c.id, c]));
  const todayIso = new Date().toISOString().split('T')[0];

  const predictions = predAgg.records.map((p) => {
    const status = String(p.prediction_status || 'active').toLowerCase();
    let timingBucket = 'upcoming';
    if (status !== 'active') {
      timingBucket = 'inactive';
    } else if (p.predicted_next_order_date && p.predicted_next_order_date < todayIso) {
      timingBucket = 'overdue';
    } else if (!p.predicted_next_order_date) {
      timingBucket = 'unscheduled';
    }

    return {
      ...p,
      _customerName: custById.get(p.customer_id)?.party_name || 'Unknown Customer',
      _timingBucket: timingBucket
    };
  });

  return sendJson(res, 200, {
    success: true,
    organizations: orgs.map((o) => ({ id: o.id, organization_name: o.organization_name })),
    predictions,
    sharedTableExists: predAgg.sharedTableExists
  });
}

async function handleOutreach(serviceClient, res) {
  const orgs = await fetchOrganizationsSafe(serviceClient);
  const [{ data: customers }, predAgg, outreachAgg] = await Promise.all([
    serviceClient.from('crr_customers').select('id, party_name').range(0, 4999),
    collectOperationalRecords(serviceClient, orgs, 'predictions'),
    collectOperationalRecords(serviceClient, orgs, 'outreach')
  ]);

  const custById = new Map((customers || []).map((c) => [c.id, c]));
  const predById = new Map(predAgg.records.map((p) => [p.id, p]));

  const outreach = outreachAgg.records.map((o) => ({
    ...o,
    _customerName: custById.get(o.customer_id)?.party_name || 'Unknown Customer',
    _prediction: predById.get(o.prediction_id) || null
  }));

  return sendJson(res, 200, {
    success: true,
    organizations: orgs.map((o) => ({ id: o.id, organization_name: o.organization_name })),
    outreach,
    sharedTableExists: outreachAgg.sharedTableExists
  });
}

async function handleQuotations(serviceClient, res) {
  const orgs = await fetchOrganizationsSafe(serviceClient);
  const orgById = new Map(orgs.map((o) => [o.id, o]));
  const { data, error } = await serviceClient.from('crr_quotations').select('*').limit(200);

  if (error) {
    return sendJson(res, 200, {
      success: true,
      schemaVerified: false,
      tableExists: !isMissingTableError(error),
      errorDetail: error.message,
      columns: [],
      quotations: [],
      organizations: orgs.map((o) => ({ id: o.id, organization_name: o.organization_name }))
    });
  }

  const rows = data || [];
  const discoveredColumns = rows.length > 0 ? Object.keys(rows[0]) : [];
  const enriched = rows.map((r) => ({
    ...r,
    _orgName: r.organisation_id ? orgById.get(r.organisation_id)?.organization_name || 'Unknown Organization' : 'N/A'
  }));

  return sendJson(res, 200, {
    success: true,
    schemaVerified: rows.length > 0,
    tableExists: true,
    note:
      rows.length === 0
        ? 'crr_quotations exists in Supabase with 0 rows; exact column definitions could not be verified from repository DDL.'
        : null,
    columns: discoveredColumns,
    quotations: enriched,
    organizations: orgs.map((o) => ({ id: o.id, organization_name: o.organization_name }))
  });
}

async function handleImports(serviceClient, res) {
  const [orgs, { data: sheets, error }] = await Promise.all([
    fetchOrganizationsSafe(serviceClient),
    serviceClient.from('crr_sheets_config').select('*').order('created_at', { ascending: false }).range(0, 999)
  ]);

  if (error) {
    return sendJson(res, 500, { success: false, error: error.message });
  }

  const orgById = new Map(orgs.map((o) => [o.id, o]));
  const imports = (sheets || []).map((s) => ({
    id: s.id,
    organisation_id: s.organisation_id,
    organization_name: orgById.get(s.organisation_id)?.organization_name || 'Unknown Organization',
    source_name: s.source_name,
    source_type: s.source_type,
    sheet_purpose: s.sheet_purpose,
    spreadsheet_id: s.spreadsheet_id || null,
    sheet_url: sanitizeUrlForDisplay(s.sheet_url || ''),
    tab_name: s.tab_name,
    description: s.description || '',
    detected_columns: Array.isArray(s.detected_columns) ? s.detected_columns : [],
    column_mappings: s.column_mappings || {},
    mapping_status: s.mapping_status || 'unknown',
    sync_status: s.sync_status || 'unknown',
    is_active: s.is_active ?? true,
    last_synced_at: s.last_synced_at || null,
    created_at: s.created_at || null
  }));

  return sendJson(res, 200, {
    success: true,
    organizations: orgs.map((o) => ({ id: o.id, organization_name: o.organization_name })),
    imports,
    jobHistorySupported: false,
    missingCapabilityNote:
      'Detailed per-run import job history (processed_records, failed_records, error_details) is not supported by the current schema because no crr_ingest_jobs table exists.'
  });
}

async function handleIntegrations(serviceClient, probeLive, res) {
  const env = getEnvConfig();
  const orgs = await fetchOrganizationsSafe(serviceClient);
  const { data: sheets } = await serviceClient.from('crr_sheets_config').select('id, organisation_id, source_type, sheet_url, sync_status, last_synced_at');

  // 1. Supabase real health check
  const supabaseCheck = {
    name: 'Supabase',
    configured: Boolean(env.supabaseUrl && env.serviceRoleKey),
    urlHost: env.supabaseUrl ? sanitizeUrlForDisplay(env.supabaseUrl) : null,
    anonKeyConfigured: Boolean(env.anonKey),
    anonKeyIsServiceRoleWarning: env.isAnonKeyServiceRole,
    healthy: false,
    checkedAt: new Date().toISOString(),
    details: ''
  };

  const { error: pingErr } = await serviceClient.from('crr_organizations').select('id').limit(1);
  if (!pingErr) {
    supabaseCheck.healthy = true;
    supabaseCheck.details = 'Connected to Supabase PostgreSQL (crr_organizations query succeeded).';
  } else {
    supabaseCheck.details = `Query failed: ${pingErr.message}`;
  }

  // 2. Claude / Anthropic health check
  const claudeCheck = {
    name: 'Anthropic Claude',
    configured: Boolean(env.anthropicKey),
    modelConfigured: 'claude-sonnet-5-5',
    healthy: null,
    checkedAt: probeLive ? new Date().toISOString() : null,
    details: env.anthropicKey
      ? 'ANTHROPIC_API_KEY is set on server. Click "Run Live Health Check" to test API reachability.'
      : 'ANTHROPIC_API_KEY is NOT set in server environment.'
  };

  if (probeLive && env.anthropicKey) {
    try {
      const apiRes = await fetch('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': env.anthropicKey,
          'anthropic-version': '2023-06-01'
        }
      });
      if (apiRes.ok) {
        const modelsData = await apiRes.json();
        const modelIds = (modelsData?.data || []).map((m) => m.id);
        const hasConfiguredModel = modelIds.includes('claude-sonnet-5-5');
        claudeCheck.healthy = true;
        claudeCheck.details = hasConfiguredModel
          ? 'Anthropic API reachable; configured model claude-sonnet-5-5 verified.'
          : `Anthropic API reachable (${modelIds.length} models listed), but configured model "claude-sonnet-5-5" was not found in available models.`;
      } else {
        claudeCheck.healthy = false;
        claudeCheck.details = `Anthropic API returned HTTP ${apiRes.status}.`;
      }
    } catch (err) {
      claudeCheck.healthy = false;
      claudeCheck.details = err?.message || 'Network error reaching Anthropic API.';
    }
  }

  // 3. Google Sheets summary
  const googleSheetRows = (sheets || []).filter((s) => typeof s.sheet_url === 'string' && s.sheet_url.startsWith('http'));
  const googleSheetsCheck = {
    name: 'Google Sheets',
    configuredCount: googleSheetRows.length,
    healthy: null,
    details:
      googleSheetRows.length > 0
        ? `${googleSheetRows.length} Google Sheet URL(s) configured in crr_sheets_config.`
        : 'No public Google Sheet URLs configured across organizations.'
  };

  // 4. n8n Webhooks summary (sanitized URLs only, never exposing secret query params)
  const n8nOrgs = orgs
    .filter((o) => o.settings?.n8n_webhook_url)
    .map((o) => ({
      organisation_id: o.id,
      organization_name: o.organization_name,
      webhook_endpoint: sanitizeUrlForDisplay(o.settings.n8n_webhook_url)
    }));

  const n8nCheck = {
    name: 'n8n Automation',
    configuredCount: n8nOrgs.length,
    healthy: null,
    organizations: n8nOrgs,
    details:
      n8nOrgs.length > 0
        ? `${n8nOrgs.length} organization(s) have an n8n webhook URL stored (not invoked by frontend).`
        : 'No n8n webhook URLs configured in crr_organizations.settings.'
  };

  return sendJson(res, 200, {
    success: true,
    integrations: {
      supabase: supabaseCheck,
      claude: claudeCheck,
      googleSheets: googleSheetsCheck,
      n8n: n8nCheck
    }
  });
}

async function handleLogs(serviceClient, res) {
  const orgs = await fetchOrganizationsSafe(serviceClient);
  const orgById = new Map(orgs.map((o) => [o.id, o]));

  const { data, error } = await serviceClient
    .from('platform_activity_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);

  if (error) {
    if (isMissingTableError(error)) {
      return sendJson(res, 200, {
        success: true,
        tableExists: false,
        logs: [],
        missingCapabilityNote:
          'platform_activity_logs table is not yet provisioned in Supabase. Review and execute supabase_platform_admin_setup.sql to enable persistent audit logging.'
      });
    }
    return sendJson(res, 500, { success: false, error: error.message });
  }

  return sendJson(res, 200, {
    success: true,
    tableExists: true,
    logs: (data || []).map((l) => ({
      ...l,
      _orgName: l.organisation_id ? orgById.get(l.organisation_id)?.organization_name || 'Unknown' : 'Platform'
    }))
  });
}

function toIndustrySlug(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function handleGetP2Data(serviceClient, res) {
  const [packsRes, uploadsRes, orgsRes] = await Promise.all([
    serviceClient
      .from('cc_industry_packs')
      .select('id, industry_key, name, description, version, status, safety_rules, ai_rules, updated_at')
      .order('name', { ascending: true }),
    serviceClient
      .from('cc_industry_pack_uploads')
      .select('id, pack_id, file_name, file_path, mode, status, error, result, uploaded_by, created_at, processed_at')
      .order('created_at', { ascending: false })
      .limit(100),
    serviceClient
      .from('cc_organisations')
      .select('organisation_name, industry_pack_id')
  ]);

  if (packsRes.error) {
    return sendJson(res, 500, { success: false, error: packsRes.error.message });
  }
  if (uploadsRes.error) {
    return sendJson(res, 500, { success: false, error: uploadsRes.error.message });
  }

  const orgCountsByPackId = {};
  if (!orgsRes.error && Array.isArray(orgsRes.data)) {
    for (const org of orgsRes.data) {
      if (org.industry_pack_id) {
        orgCountsByPackId[org.industry_pack_id] = (orgCountsByPackId[org.industry_pack_id] || 0) + 1;
      }
    }
  }

  return sendJson(res, 200, {
    success: true,
    packs: packsRes.data || [],
    uploads: uploadsRes.data || [],
    orgCountsByPackId
  });
}

async function handleGetP2PackArticles(serviceClient, packId, res) {
  const { data, error } = await serviceClient
    .from('cc_industry_pack_articles')
    .select('id, pack_id, category, title, content, status, version, updated_at')
    .eq('pack_id', packId)
    .order('updated_at', { ascending: false });

  if (error) {
    return sendJson(res, 500, { success: false, error: error.message });
  }

  return sendJson(res, 200, {
    success: true,
    articles: data || []
  });
}

async function handleCreateP2Upload(serviceClient, admin, req, res) {
  let body;
  try {
    body = await readJsonBody(req, 16 * 1024 * 1024);
  } catch (err) {
    return sendJson(res, 400, { success: false, error: err?.message || 'Invalid upload payload' });
  }

  const fileName = String(body.fileName || '').trim();
  const fileBase64 = String(body.fileBase64 || '');
  const contentType = String(body.contentType || 'application/octet-stream');
  const packId = body.packId ? String(body.packId).trim() : '';
  const newIndustryName = body.newIndustryName ? String(body.newIndustryName).trim() : '';
  const requestedMode = body.mode === 'replace' ? 'replace' : 'add';

  if (!fileName || !fileBase64) {
    return sendJson(res, 400, { success: false, error: 'File name and file content are required.' });
  }

  const extMatch = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';
  if (ext === 'docx' || ext === 'doc') {
    return sendJson(res, 400, { success: false, error: 'Save as PDF first' });
  }
  if (!['pdf', 'txt', 'md'].includes(ext)) {
    return sendJson(res, 400, { success: false, error: 'Only PDF, TXT, or MD files are allowed.' });
  }

  const fileBuffer = Buffer.from(fileBase64, 'base64');
  if (!fileBuffer.length) {
    return sendJson(res, 400, { success: false, error: 'Uploaded file is empty.' });
  }
  if (fileBuffer.length > 10 * 1024 * 1024) {
    return sendJson(res, 400, { success: false, error: 'File exceeds maximum size of 10 MB.' });
  }

  let pack = null;
  let mode = requestedMode;

  if (newIndustryName) {
    const industryKey = toIndustrySlug(newIndustryName);
    if (!industryKey) {
      return sendJson(res, 400, { success: false, error: 'Please enter a valid industry name.' });
    }

    const { data: existingPack, error: existingErr } = await serviceClient
      .from('cc_industry_packs')
      .select('id')
      .eq('industry_key', industryKey)
      .maybeSingle();

    if (existingErr) {
      return sendJson(res, 500, { success: false, error: existingErr.message });
    }
    if (existingPack) {
      return sendJson(res, 409, {
        success: false,
        error: `An industry pack with key "${industryKey}" already exists.`
      });
    }

    const { data: createdPack, error: createErr } = await serviceClient
      .from('cc_industry_packs')
      .insert({
        industry_key: industryKey,
        name: newIndustryName,
        status: 'draft'
      })
      .select('id, industry_key, name, description, version, status, safety_rules, ai_rules, updated_at')
      .single();

    if (createErr || !createdPack) {
      return sendJson(res, 500, { success: false, error: createErr?.message || 'Failed to create industry pack.' });
    }

    pack = createdPack;
    mode = 'add';
  } else if (packId) {
    const { data: foundPack, error: findErr } = await serviceClient
      .from('cc_industry_packs')
      .select('id, industry_key, name, description, version, status, safety_rules, ai_rules, updated_at')
      .eq('id', packId)
      .maybeSingle();

    if (findErr) {
      return sendJson(res, 500, { success: false, error: findErr.message });
    }
    if (!foundPack) {
      return sendJson(res, 404, { success: false, error: 'Selected industry pack was not found.' });
    }
    pack = foundPack;
  } else {
    return sendJson(res, 400, { success: false, error: 'Select an existing industry or create a new one.' });
  }

  // Block a second upload if one is pending or processing for this pack
  const { data: activeUploads, error: activeErr } = await serviceClient
    .from('cc_industry_pack_uploads')
    .select('id, status')
    .eq('pack_id', pack.id)
    .in('status', ['pending', 'processing'])
    .limit(1);

  if (activeErr) {
    return sendJson(res, 500, { success: false, error: activeErr.message });
  }
  if (activeUploads && activeUploads.length > 0) {
    return sendJson(res, 409, {
      success: false,
      error: 'An upload is already pending or processing for this pack. Please wait until it finishes.'
    });
  }

  const fileUuid = crypto.randomUUID();
  const storagePath = `industry-packs/${pack.industry_key}/${fileUuid}.${ext}`;

  const { error: storageErr } = await serviceClient.storage
    .from('cc-kb-documents')
    .upload(storagePath, fileBuffer, {
      contentType,
      upsert: false
    });

  if (storageErr) {
    return sendJson(res, 500, { success: false, error: `Storage upload failed: ${storageErr.message}` });
  }

  const { data: uploadRow, error: insertErr } = await serviceClient
    .from('cc_industry_pack_uploads')
    .insert({
      pack_id: pack.id,
      file_name: fileName,
      file_path: storagePath,
      mode,
      status: 'pending',
      uploaded_by: admin.email
    })
    .select('id, pack_id, file_name, file_path, mode, status, error, result, uploaded_by, created_at, processed_at')
    .single();

  if (insertErr) {
    return sendJson(res, 500, { success: false, error: insertErr.message });
  }

  await tryWriteAuditLog(serviceClient, {
    admin_email: admin.email,
    action: 'p2_pack_upload_created',
    target_type: 'cc_industry_pack_uploads',
    target_id: uploadRow.id,
    details: { pack_id: pack.id, industry_key: pack.industry_key, file_name: fileName, mode }
  });

  return sendJson(res, 201, {
    success: true,
    pack,
    upload: uploadRow
  });
}

async function handleUpdateP2ArticleStatus(serviceClient, admin, articleId, req, res) {
  const body = await readJsonBody(req);
  const nextStatus = String(body.status || '').trim().toLowerCase();

  if (!['published', 'approved', 'archived'].includes(nextStatus)) {
    return sendJson(res, 400, { success: false, error: 'Invalid article status.' });
  }

  const { data, error } = await serviceClient
    .from('cc_industry_pack_articles')
    .update({
      status: nextStatus,
      updated_at: new Date().toISOString()
    })
    .eq('id', articleId)
    .select('id, pack_id, category, title, content, status, version, updated_at')
    .single();

  if (error) {
    return sendJson(res, 500, { success: false, error: error.message });
  }

  await tryWriteAuditLog(serviceClient, {
    admin_email: admin.email,
    action: 'p2_article_status_updated',
    target_type: 'cc_industry_pack_articles',
    target_id: articleId,
    details: { status: nextStatus }
  });

  return sendJson(res, 200, {
    success: true,
    article: data
  });
}

export function attachAdminMiddleware(server) {
  server.middlewares.use('/api/admin', async (req, res, next) => {
    const fullUrl = new URL(req.url || '/', 'http://localhost');
    const path = fullUrl.pathname;
    const method = (req.method || 'GET').toUpperCase();

    try {
      // Public admin auth endpoints
      if (path === '/auth/login' && method === 'POST') {
        return await handleLogin(req, res);
      }

      if (path === '/auth/logout' && method === 'POST') {
        clearSessionCookies(res);
        return sendJson(res, 200, { success: true });
      }

      if (path === '/auth/session' && method === 'GET') {
        const sessionRes = await resolveAdminSession(req, res);
        if (!sessionRes.ok) {
          return sendJson(res, sessionRes.status, {
            success: false,
            authenticated: sessionRes.status === 403,
            isAdmin: false,
            code: sessionRes.code,
            error: sessionRes.message,
            userEmail: sessionRes.userEmail || ''
          });
        }
        return sendJson(res, 200, {
          success: true,
          authenticated: true,
          isAdmin: true,
          admin: sessionRes.admin
        });
      }

      // All endpoints below require a verified Platform Admin session
      const auth = await resolveAdminSession(req, res);
      if (!auth.ok) {
        return sendJson(res, auth.status, {
          success: false,
          code: auth.code,
          error: auth.message
        });
      }

      const { serviceClient, admin } = auth;

      if (path === '/overview' && method === 'GET') {
        return await handleOverview(serviceClient, res);
      }
      if (path === '/organizations' && method === 'GET') {
        return await handleOrganizations(serviceClient, res);
      }
      const orgPatchMatch = path.match(/^\/organizations\/([0-9a-f-]{36})$/i);
      if (orgPatchMatch && method === 'PATCH') {
        return await handleUpdateOrganization(serviceClient, admin, orgPatchMatch[1], req, res);
      }
      if (path === '/users' && method === 'GET') {
        return await handleUsers(serviceClient, res);
      }
      if (path === '/customers' && method === 'GET') {
        return await handleCustomers(serviceClient, res);
      }
      if (path === '/orders' && method === 'GET') {
        return await handleOrders(serviceClient, res);
      }
      if (path === '/predictions' && method === 'GET') {
        return await handlePredictions(serviceClient, res);
      }
      if (path === '/outreach' && method === 'GET') {
        return await handleOutreach(serviceClient, res);
      }
      if (path === '/quotations' && method === 'GET') {
        return await handleQuotations(serviceClient, res);
      }
      if (path === '/imports' && method === 'GET') {
        return await handleImports(serviceClient, res);
      }
      if (path === '/integrations' && method === 'GET') {
        const probeLive = fullUrl.searchParams.get('probe') === '1';
        return await handleIntegrations(serviceClient, probeLive, res);
      }
      if (path === '/logs' && method === 'GET') {
        return await handleLogs(serviceClient, res);
      }
      if (path === '/p2/packs' && method === 'GET') {
        return await handleGetP2Data(serviceClient, res);
      }
      const p2ArticlesMatch = path.match(/^\/p2\/packs\/([0-9a-f-]{36})\/articles$/i);
      if (p2ArticlesMatch && method === 'GET') {
        return await handleGetP2PackArticles(serviceClient, p2ArticlesMatch[1], res);
      }
      if (path === '/p2/uploads' && method === 'POST') {
        return await handleCreateP2Upload(serviceClient, admin, req, res);
      }
      const p2ArticlePatchMatch = path.match(/^\/p2\/articles\/([0-9a-f-]{36})$/i);
      if (p2ArticlePatchMatch && method === 'PATCH') {
        return await handleUpdateP2ArticleStatus(serviceClient, admin, p2ArticlePatchMatch[1], req, res);
      }

      return sendJson(res, 404, { success: false, error: `Unknown admin API route: ${method} /api/admin${path}` });
    } catch (err) {
      return sendJson(res, 500, {
        success: false,
        error: err?.message || 'Unexpected admin server error.'
      });
    }
  });
}
