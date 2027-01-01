/**
 * P3 Document Verification & Audit Control — Server API handlers & Supabase orchestration.
 */
import { createClient } from '@supabase/supabase-js';
import {
  evaluateAuditRun,
  getPlanCapabilities,
  normalizeIdentifier,
  tokenSimilarity,
  validatePlanAccess
} from './auditEngine.mjs';
import { estimateDocumentPages, extractAuditDocument, mapWithConcurrency } from './auditOcr.mjs';
import { normalizeDate, toNumber } from './ingestUtils.mjs';
import { supabaseConfig } from './supabaseServer.mjs';
import { parseGstJsonPayload } from '../shared/gstParse.mjs';
import { resolveOrgWhatsappSender, sendAuditWhatsappMessage } from './auditWhatsapp.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9_]{2,32}$/;

let overrideClient = null;
let defaultClient = null;
const orgPersistLocks = new Map();

function withOrgPersistLock(lockKey, fn) {
  const key = String(lockKey || 'default');
  const prev = orgPersistLocks.get(key) || Promise.resolve();
  const next = prev.then(() => fn(), () => fn());
  orgPersistLocks.set(key, next);
  return next.finally(() => {
    if (orgPersistLocks.get(key) === next) {
      orgPersistLocks.delete(key);
    }
  });
}

export function setAuditSupabaseClient(client) {
  overrideClient = client;
}

function getDb() {
  if (overrideClient) return overrideClient;
  if (!defaultClient) {
    const { url, key } = supabaseConfig();
    defaultClient = createClient(url, key);
  }
  return defaultClient;
}

function orgTables(orgSlug) {
  return {
    runs: `org_${orgSlug}_audit_runs`,
    docs: `org_${orgSlug}_audit_documents`,
    checks: `org_${orgSlug}_audit_checks`,
    exceptions: `org_${orgSlug}_audit_exceptions`,
    approvals: `org_${orgSlug}_audit_approvals`,
    gst: `org_${orgSlug}_audit_gst`
  };
}

const AUDIT_STORAGE_BUCKET = 'audit-documents';
const ensuredStorageClients = new WeakSet();

async function ensureAuditStorageBucket(supabase) {
  if (!supabase?.storage || typeof supabase.storage.getBucket !== 'function') return false;
  if (ensuredStorageClients.has(supabase)) return true;

  const { data, error } = await supabase.storage.getBucket(AUDIT_STORAGE_BUCKET);
  if (!error && data) {
    ensuredStorageClients.add(supabase);
    return true;
  }

  if (typeof supabase.storage.createBucket === 'function') {
    const { error: createErr } = await supabase.storage.createBucket(AUDIT_STORAGE_BUCKET, {
      public: false,
      fileSizeLimit: 26214400
    });
    if (!createErr || /already exists|duplicate/i.test(String(createErr.message || ''))) {
      ensuredStorageClients.add(supabase);
      return true;
    }
  }
  return false;
}

async function uploadOrgDocumentToStorage(supabase, { orgSlug, auditType, runId, docType, fileName, mimeType, fileBase64 }) {
  if (!fileBase64 || !supabase?.storage || typeof supabase.storage.from !== 'function') return '';
  const ready = await ensureAuditStorageBucket(supabase);
  if (!ready) return '';

  const safeName = String(fileName || 'document')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(-80) || 'document';
  const safeDocType = String(docType || 'doc').replace(/[^a-z0-9_]+/gi, '_').toLowerCase();
  const storagePath = `org_${orgSlug}/${auditType}/${runId}/${safeDocType}_${Date.now()}_${safeName}`;
  const buffer = Buffer.from(fileBase64, 'base64');

  const { error } = await supabase.storage.from(AUDIT_STORAGE_BUCKET).upload(storagePath, buffer, {
    contentType: mimeType || 'application/octet-stream',
    upsert: false
  });
  if (error) {
    console.warn(`[P3 Storage] Failed to upload ${storagePath}: ${error.message}`);
    return '';
  }
  return storagePath;
}

function fail(error) {
  return { success: false, error };
}

function isSafeWebhookUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return false;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return false;
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]'
  ) {
    return false;
  }
  // Block RFC1918, loopback, link-local / cloud metadata (169.254.169.254), and IPv6 ULA
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return false;
  const m172 = host.match(/^172\.(\d+)\./);
  if (m172 && Number(m172[1]) >= 16 && Number(m172[1]) <= 31) return false;
  if (/^\[?(fe80:|fc00:|fd[0-9a-f]{2}:)/i.test(host)) return false;
  return true;
}

async function downloadOrgDocumentBase64(supabase, orgSlug, storagePath) {
  const clean = String(storagePath || '').trim();
  if (!clean.startsWith(`org_${orgSlug}/`)) {
    throw new Error('Stored document path does not belong to this organization.');
  }
  if (!supabase?.storage || typeof supabase.storage.from !== 'function') {
    throw new Error('Storage service unavailable to read uploaded document.');
  }
  const { data, error } = await supabase.storage.from(AUDIT_STORAGE_BUCKET).download(clean);
  if (error || !data) {
    throw new Error(error?.message || `Could not download document from storage (${clean}).`);
  }
  if (Buffer.isBuffer(data)) return data.toString('base64');
  if (data instanceof Uint8Array) return Buffer.from(data).toString('base64');
  if (typeof data.arrayBuffer === 'function') {
    const ab = await data.arrayBuffer();
    return Buffer.from(ab).toString('base64');
  }
  throw new Error('Unsupported storage download format.');
}

async function dispatchN8nWebhook(webhookUrl, payload) {
  const url = String(webhookUrl || '').trim();
  if (!url || !isSafeWebhookUrl(url)) {
    return { sent: false, skipped: !url, error: url ? 'Blocked unsafe webhook URL.' : undefined };
  }
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000)
    });
    return { sent: res.ok, status: res.status };
  } catch (err) {
    return { sent: false, error: err?.message || 'Webhook request failed' };
  }
}

async function resolveOrgContext({ orgId, orgSlug, legalEntityId, stockBookId } = {}) {
  const supabase = getDb();
  let orgRow = null;
  if (orgId && UUID_RE.test(String(orgId))) {
    const { data } = await supabase.from('crr_organizations').select('*').eq('id', orgId).limit(1).single();
    orgRow = data || null;
  } else if (orgSlug && SLUG_RE.test(String(orgSlug))) {
    const { data } = await supabase
      .from('crr_organizations')
      .select('*')
      .eq('settings->>org_slug', orgSlug)
      .limit(1)
      .single();
    orgRow = data || null;
  }

  if (!orgRow) return { error: 'Organization not found.' };
  const resolvedSlug = orgRow.settings?.org_slug || orgSlug;
  if (!SLUG_RE.test(String(resolvedSlug || ''))) {
    return { error: 'Valid organization slug is required.' };
  }

  let [{ data: entities }, { data: books }, { data: profiles }] = await Promise.all([
    supabase.from('audit_legal_entities').select('*').eq('organisation_id', orgRow.id),
    supabase.from('audit_stock_books').select('*').eq('organisation_id', orgRow.id),
    supabase.from('audit_profiles').select('*').eq('organisation_id', orgRow.id)
  ]);

  let p3Provisioned = Boolean(orgRow.settings?.tables?.audit_runs && orgRow.settings?.tables?.audit_documents);

  // Auto-provision P3 tables, default entity, stock book, and profile when missing for this org
  if (!p3Provisioned || !(entities || []).length || !(books || []).length) {
    const { data: rpcData, error: rpcErr } = await supabase.rpc('provision_org_audit_tables', {
      p_org_slug: resolvedSlug,
      p_org_id: orgRow.id,
      p_plan_tier: (profiles || [])[0]?.plan_tier || 'growth',
      p_industry: orgRow.industry_vertical || 'general'
    });
    if (!rpcErr && rpcData?.success) {
      if (rpcData?.tables?.audit_runs) p3Provisioned = true;
      const [e2, b2, p2] = await Promise.all([
        supabase.from('audit_legal_entities').select('*').eq('organisation_id', orgRow.id),
        supabase.from('audit_stock_books').select('*').eq('organisation_id', orgRow.id),
        supabase.from('audit_profiles').select('*').eq('organisation_id', orgRow.id)
      ]);
      entities = e2.data;
      books = b2.data;
      profiles = p2.data;
    }
  }

  const entity =
    (legalEntityId && (entities || []).find((e) => e.id === legalEntityId)) ||
    (entities || []).find((e) => e.is_default) ||
    (entities || [])[0] ||
    null;

  const book =
    (stockBookId && (books || []).find((b) => b.id === stockBookId)) ||
    (books || []).find((b) => b.legal_entity_id === entity?.id && b.is_default) ||
    (books || [])[0] ||
    null;

  const profile =
    (profiles || []).find((p) => p.legal_entity_id === entity?.id && p.stock_book_id === book?.id) ||
    (profiles || [])[0] ||
    {
      organisation_id: orgRow.id,
      legal_entity_id: entity?.id || null,
      stock_book_id: book?.id || null,
      plan_tier: 'growth',
      industry_vertical: orgRow.industry_vertical || 'general',
      enabled_flows: { purchase: true, sales: false },
      item_schema: [],
      tolerances: {}
    };

  return {
    org: orgRow,
    orgId: orgRow.id,
    orgSlug: resolvedSlug,
    p3Provisioned,
    entityId: entity?.id || profile.legal_entity_id || null,
    stockBookId: book?.id || profile.stock_book_id || null,
    entities: entities || [],
    stockBooks: books || [],
    profile
  };
}

/** Collapse append-only superseded documents so only the latest version of each document participates in checks. */
export function getEffectiveDocuments(allDocs = []) {
  const supersededIds = new Set(
    allDocs.map((d) => d.supersedes_document_id).filter(Boolean)
  );
  return allDocs.filter((d) => !supersededIds.has(d.id));
}

function isMissingRelationErr(error, tableName) {
  const msg = String(error?.message || '').toLowerCase();
  return msg.includes(tableName) && (msg.includes('does not exist') || msg.includes('schema cache') || msg.includes('not found'));
}

async function loadOrgAlerts(supabase, orgId, profile) {
  if (supabase) {
    const { data, error } = await supabase
      .from('audit_alerts')
      .select('id, alert_type, severity, title, message, audit_run_id, read, created_at')
      .eq('organisation_id', orgId)
      .order('created_at', { ascending: false })
      .limit(50);
    if (!error && Array.isArray(data) && data.length > 0) {
      return data.map((a) => ({
        id: a.id,
        alert_type: a.alert_type,
        severity: a.severity,
        title: a.title,
        message: a.message,
        run_id: a.audit_run_id || null,
        read: Boolean(a.read),
        created_at: a.created_at
      }));
    }
    if (!error && Array.isArray(profile?.settings?.internal_alerts) && profile.settings.internal_alerts.length > 0) {
      return profile.settings.internal_alerts;
    }
    if (!error) return [];
  }
  return Array.isArray(profile?.settings?.internal_alerts) ? profile.settings.internal_alerts : [];
}

async function resolveOrgSenderChannels(supabase, orgId, orgSettings = {}) {
  let email = null;
  let whatsapp = null;
  let source = '';

  // Primary for P3 WhatsApp: per-org Meta Embedded Signup row in audit_whatsapp_integrations
  if (supabase && orgId) {
    try {
      const { data: waRows } = await supabase
        .from('audit_whatsapp_integrations')
        .select('id, provider, status, waba_id, phone_number_id, phone_number, verified_name')
        .eq('organisation_id', orgId)
        .eq('status', 'active')
        .order('updated_at', { ascending: false })
        .limit(1);
      const wa = waRows?.[0];
      if (wa?.phone_number_id) {
        whatsapp = {
          account_id: wa.id || '',
          account_name: String(wa.verified_name || wa.phone_number || '').trim(),
          phone_number_id: String(wa.phone_number_id).trim(),
          display_phone: String(wa.phone_number || '').trim(),
          waba_id: String(wa.waba_id || '').trim(),
          provider: String(wa.provider || 'meta_embedded').trim()
        };
        source = 'audit_whatsapp_integrations';
      }
    } catch {
      // Optional table before migration runs
    }
  }

  // Secondary: shared cc_channel_accounts table (reused by P1/P2/P3; no secrets selected)
  if (supabase && orgId) {
    try {
      const { data: accounts } = await supabase
        .from('cc_channel_accounts')
        .select('id, channel, account_name, email_address, provider, provider_account_id, is_active')
        .eq('organisation_id', orgId)
        .eq('is_active', true);
      for (const acc of accounts || []) {
        const ch = String(acc?.channel || '').toLowerCase();
        if (ch === 'email' && !email && acc.email_address) {
          email = {
            account_id: acc.id || '',
            account_name: String(acc.account_name || '').trim(),
            address: String(acc.email_address).trim(),
            provider: String(acc.provider || '').trim()
          };
        } else if (ch === 'whatsapp' && !whatsapp && acc.provider_account_id) {
          whatsapp = {
            account_id: acc.id || '',
            account_name: String(acc.account_name || '').trim(),
            phone_number_id: String(acc.provider_account_id).trim(),
            display_phone: String(acc.email_address || '').trim(),
            provider: String(acc.provider || 'meta_whatsapp').trim()
          };
        }
      }
      if ((email || whatsapp) && !source) source = 'cc_channel_accounts';
    } catch {
      // Optional shared table; ignore if absent
    }
  }

  // Fallback: future P1 crr_organizations.settings.channels shape (no secrets stored here)
  const settingsCh = orgSettings?.channels && typeof orgSettings.channels === 'object' ? orgSettings.channels : {};
  if (!email && settingsCh.email?.address) {
    email = {
      account_id: String(settingsCh.email.account_id || '').trim(),
      account_name: String(settingsCh.email.account_name || '').trim(),
      address: String(settingsCh.email.address).trim(),
      provider: String(settingsCh.email.provider || 'gmail').trim()
    };
    if (!source) source = 'org_settings_channels';
  }
  if (!whatsapp && settingsCh.whatsapp?.phone_number_id) {
    whatsapp = {
      account_id: String(settingsCh.whatsapp.account_id || '').trim(),
      account_name: String(settingsCh.whatsapp.account_name || '').trim(),
      phone_number_id: String(settingsCh.whatsapp.phone_number_id).trim(),
      display_phone: String(settingsCh.whatsapp.display_phone || '').trim(),
      provider: String(settingsCh.whatsapp.provider || 'meta_whatsapp').trim()
    };
    if (!source) source = 'org_settings_channels';
  }

  return { email, whatsapp, source };
}

async function resolveOrgOwnerEmail(supabase, orgId, profile, actorEmail = '') {
  const configured = String(profile?.settings?.internal_alert_email || '').trim();
  if (configured) return configured;

  if (supabase && orgId && typeof supabase.auth?.admin?.getUserById === 'function') {
    try {
      const { data: members } = await supabase
        .from('crr_organization_members')
        .select('user_id, role, created_at')
        .eq('organisation_id', orgId);
      const list = Array.isArray(members) ? members : [];
      const rank = (role) => {
        const r = String(role || '').toLowerCase();
        if (r === 'owner') return 0;
        if (r === 'admin') return 1;
        if (r === 'manager') return 2;
        return 3;
      };
      const sorted = [...list].sort((a, b) => rank(a.role) - rank(b.role));
      for (const m of sorted) {
        if (!m?.user_id) continue;
        const { data: userRes } = await supabase.auth.admin.getUserById(m.user_id);
        const email = String(userRes?.user?.email || '').trim();
        if (email) return email;
      }
    } catch {
      // Optional lookup; ignore if table or admin API is unavailable
    }
  }

  return String(actorEmail || '').trim();
}

async function pushInternalAlerts({ supabase, profile, alertsToAdd = [], orgId, orgSlug, orgName = '', actorEmail = '' }) {
  const incoming = (alertsToAdd || []).filter(Boolean).map((a) => ({
    alert_type: a.alert_type || 'exception',
    severity: ['info', 'warning', 'critical'].includes(a.severity) ? a.severity : 'info',
    title: a.title || 'P3 Internal Alert',
    message: a.message || '',
    run_id: a.run_id || null,
    read: false,
    created_at: a.created_at || new Date().toISOString()
  }));
  if (incoming.length === 0) return loadOrgAlerts(supabase, orgId || profile?.organisation_id, profile);

  let nextAlerts = [];
  let wroteNormalized = false;

  if (supabase && orgId) {
    const rows = incoming.map((a) => ({
      organisation_id: orgId,
      legal_entity_id: profile?.legal_entity_id || null,
      stock_book_id: profile?.stock_book_id || null,
      audit_run_id: a.run_id || null,
      alert_type: a.alert_type,
      severity: a.severity,
      title: a.title,
      message: a.message,
      read: false,
      created_at: a.created_at
    }));
    const { error: insertErr } = await supabase.from('audit_alerts').insert(rows);
    if (!insertErr) {
      wroteNormalized = true;
      nextAlerts = await loadOrgAlerts(supabase, orgId, profile);
    } else if (!isMissingRelationErr(insertErr, 'audit_alerts')) {
      console.warn(`[P3 Alerts] Normalized alert insert failed: ${insertErr.message}`);
    }
  }

  // Fallback for DBs that have not run supabase_p3_audit_scale_upgrade.sql yet
  if (!wroteNormalized) {
    const stampedIncoming = incoming.map((a) => ({
      ...a,
      id: `alrt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
    }));
    nextAlerts = await withOrgPersistLock(`alerts:${orgId || profile?.id || 'default'}`, async () => {
      let baseSettings = profile?.settings || {};
      if (profile?.id && supabase) {
        const { data: freshProfile } = await supabase
          .from('audit_profiles')
          .select('settings')
          .eq('id', profile.id)
          .limit(1)
          .single();
        if (freshProfile?.settings && typeof freshProfile.settings === 'object') {
          baseSettings = freshProfile.settings;
        }
      }

      const existing = Array.isArray(baseSettings.internal_alerts) ? baseSettings.internal_alerts : [];
      const merged = [...stampedIncoming, ...existing].slice(0, 50);
      const nextSettings = { ...baseSettings, internal_alerts: merged };

      if (profile?.id && supabase) {
        await supabase
          .from('audit_profiles')
          .update({ settings: nextSettings, updated_at: new Date().toISOString() })
          .eq('id', profile.id);
        profile.settings = nextSettings;
      }
      return merged;
    });
  }

  const webhookTarget = resolveOrgWebhookUrl({ profile }, 'internal');
  if (webhookTarget) {
    const ownerEmail = await resolveOrgOwnerEmail(supabase, orgId, profile, actorEmail);
    await dispatchN8nWebhook(webhookTarget, {
      event: 'audit_internal_alert',
      sender_mode: 'platform',
      org_id: orgId,
      org_slug: orgSlug,
      org_name: orgName || '',
      recipient_email: ownerEmail,
      alerts: incoming
    });
  }

  return nextAlerts;
}

const DOC_REF_PRIORITY = ['invoice', 'sales_invoice', 'po', 'sales_order'];

function readExtractedDocRef(d) {
  return String(
    d?.extracted_header?.doc_number ||
      d?.extracted_header?.invoice_number ||
      d?.extracted_header?.po_number ||
      d?.extracted_header?.so_number ||
      d?.doc_number ||
      ''
  ).trim();
}

function resolveRunKeysAndDuplicates({ explicitRefKey, auditType, extractedDocs, priorDocs, priorRuns }) {
  const extractedRefDoc =
    DOC_REF_PRIORITY
      .map((t) => extractedDocs.find((d) => String(d.doc_type || '').toLowerCase() === t && readExtractedDocRef(d)))
      .find(Boolean) ||
    extractedDocs.find((d) => readExtractedDocRef(d));
  const extractedRefKey = readExtractedDocRef(extractedRefDoc);
  const extractedDocNumbers = extractedDocs
    .map((d) => ({ doc_type: String(d.doc_type || '').toLowerCase(), doc_number: readExtractedDocRef(d) }))
    .filter((d) => d.doc_number);

  const existingRunsList = priorRuns || [];
  const serialPrefix = auditType === 'sales' ? 'SALES' : 'PUR';
  const serialRe = new RegExp(`^${serialPrefix}-(\\d+)$`, 'i');
  const existingRefSet = new Set(existingRunsList.map((r) => String(r.reference_key || '').trim().toUpperCase()));
  let maxSerial = 0;
  for (const r of existingRunsList) {
    const m = String(r.reference_key || '').trim().match(serialRe);
    if (m) maxSerial = Math.max(maxSerial, Number(m[1]) || 0);
  }
  let nextSerial = maxSerial + 1;
  let generatedSerialRef = `${serialPrefix}-${String(nextSerial).padStart(2, '0')}`;
  while (existingRefSet.has(generatedSerialRef.toUpperCase())) {
    nextSerial += 1;
    generatedSerialRef = `${serialPrefix}-${String(nextSerial).padStart(2, '0')}`;
  }

  // If user didn't pass a custom key, or two concurrent tabs submitted the same auto-serial prefix, pick next free serial
  const explicitLooksLikeAutoSerial = serialRe.test(explicitRefKey);
  const referenceKey =
    explicitRefKey && !(explicitLooksLikeAutoSerial && existingRefSet.has(explicitRefKey.toUpperCase()))
      ? explicitRefKey
      : generatedSerialRef;

  const prior = priorDocs || [];
  const priorExtractedSet = new Set([
    ...prior.map((d) => normalizeIdentifier(d.doc_number)).filter(Boolean),
    ...existingRunsList.map((r) => normalizeIdentifier(r.metadata?.extracted_reference_key)).filter(Boolean)
  ]);
  const isDuplicateExtractedKey = Boolean(extractedRefKey && priorExtractedSet.has(normalizeIdentifier(extractedRefKey)));

  return {
    referenceKey,
    extractedRefDoc,
    extractedRefKey,
    extractedDocNumbers,
    isDuplicateExtractedKey,
    prior
  };
}

function evaluateDocsWithDuplicateCheck({
  explicitRefKey = '',
  auditType,
  planTier,
  profile,
  docs,
  masterParties,
  masterItems,
  priorDocs = [],
  priorRuns = []
}) {
  const keyMeta = resolveRunKeysAndDuplicates({
    explicitRefKey,
    auditType,
    extractedDocs: docs,
    priorDocs,
    priorRuns
  });
  const { extractedRefDoc, extractedRefKey, isDuplicateExtractedKey, prior } = keyMeta;
  const existingKeys = prior.map((d) => d.traceability_key).filter(Boolean);
  const existingInvoices = prior
    .filter((d) => d.doc_type === 'invoice' || d.doc_type === 'sales_invoice')
    .map((d) => d.doc_number)
    .filter(Boolean);

  const evaluation = evaluateAuditRun({
    auditType,
    planTier,
    profile,
    documents: docs,
    masterParties,
    masterItems,
    existingTraceabilityKeys: existingKeys,
    existingInvoiceNumbers: existingInvoices
  });

  if (
    isDuplicateExtractedKey &&
    !evaluation.exceptions.some((e) => String(e.title || '').toLowerCase().includes(extractedRefKey.toLowerCase()))
  ) {
    evaluation.exceptions.push({
      document_id: null,
      doc_type: String(extractedRefDoc?.doc_type || ''),
      exception_type: 'duplicate_extracted_key',
      severity: 'critical',
      title: `Duplicate document key: ${extractedRefKey}`,
      description: `Document reference "${extractedRefKey}" was already extracted and stored in a prior audit.`,
      ai_suggested_action: { action: 'verify_duplicate_document', extracted_reference_key: extractedRefKey }
    });
    evaluation.overall_status = 'critical';
    evaluation.risk_tier = 'high';
    evaluation.audit_score = Number(Math.max(0, Number(evaluation.audit_score || 0) - 20).toFixed(2));
    evaluation.summary = `${evaluation.checks.filter((c) => c.status !== 'match').length} check variance(s) and ${evaluation.exceptions.length} exception(s) flagged.`;
  }

  return { evaluation, keyMeta };
}

async function computeQuotaSummary(orgId, planTier, settings = {}) {
  const caps = getPlanCapabilities(planTier);
  const period = new Date().toISOString().slice(0, 7);
  const topupCeiling =
    settings?.topup_ceiling_pages !== undefined && settings?.topup_ceiling_pages !== null && settings?.topup_ceiling_pages !== ''
      ? Math.max(0, Number(settings.topup_ceiling_pages))
      : null;

  if (!caps.allowed) {
    return {
      billing_period: period,
      pool_limit: 0,
      pool_used: 0,
      topup_remaining: 0,
      topup_ceiling_pages: topupCeiling,
      next_topup_expiry: null,
      remaining: 0,
      usage_pct: 0,
      alert_80_pct: false
    };
  }
  const db = getDb();
  const { data: rpcSummary, error: rpcErr } = await db.rpc('get_audit_quota_summary', {
    p_org_id: orgId,
    p_plan_tier: planTier
  });
  if (!rpcErr && rpcSummary && rpcSummary.pool_limit !== undefined) {
    return {
      ...rpcSummary,
      topup_ceiling_pages: topupCeiling
    };
  }

  const { data: ledger } = await db
    .from('audit_usage_ledger')
    .select('billing_period, entry_type, pages_delta, is_topup, expires_at')
    .eq('organisation_id', orgId);

  const rows = ledger || [];
  const poolUsed = Math.max(
    0,
    rows
      .filter(
        (r) =>
          r.billing_period === period &&
          (r.entry_type === 'page_consumption' || r.entry_type === 'adjustment') &&
          !r.is_topup
      )
      .reduce((acc, r) => acc + -Number(r.pages_delta || 0), 0)
  );

  const now = Date.now();
  const activeTopups = rows.filter((r) => r.is_topup && (!r.expires_at || Date.parse(r.expires_at) > now));
  const topupRemaining = activeTopups.reduce((acc, r) => acc + Number(r.pages_delta || 0), 0);
  const nextExpiry = activeTopups
    .map((r) => r.expires_at)
    .filter(Boolean)
    .sort()[0] || null;

  const remaining = Math.max(caps.monthlyPages - poolUsed, 0) + Math.max(topupRemaining, 0);
  const usagePct = caps.monthlyPages > 0 ? Number(((poolUsed / caps.monthlyPages) * 100).toFixed(2)) : 0;

  return {
    billing_period: period,
    pool_limit: caps.monthlyPages,
    pool_used: poolUsed,
    topup_remaining: Math.max(topupRemaining, 0),
    topup_ceiling_pages: topupCeiling,
    next_topup_expiry: topupRemaining > 0 ? nextExpiry : null,
    remaining,
    usage_pct: usagePct,
    alert_80_pct: usagePct >= 80
  };
}

export async function runAuditTenants() {
  const supabase = getDb();
  const { data: orgs, error } = await supabase
    .from('crr_organizations')
    .select('id, organization_name, industry_vertical, currency, created_at, settings')
    .order('created_at', { ascending: false });
  if (error) return fail(`Supabase error: ${error.message}`);

  const { data: profiles } = await supabase.from('audit_profiles').select('organisation_id, plan_tier, industry_vertical, enabled_flows');
  const profileMap = new Map((profiles || []).map((p) => [p.organisation_id, p]));

  const organizations = (orgs || []).map((o) => {
    const prof = profileMap.get(o.id);
    const tables = o.settings?.tables || {};
    return {
      id: o.id,
      organization_name: o.organization_name,
      org_slug: o.settings?.org_slug || '',
      industry_vertical: prof?.industry_vertical || o.industry_vertical || 'general',
      currency: o.currency || 'INR',
      plan_tier: prof?.plan_tier || 'growth',
      p3_provisioned: Boolean(tables.audit_runs && tables.audit_documents),
      tables
    };
  });

  return { success: true, organizations };
}

export async function runAuditProvision(params = {}) {
  const orgId = params.orgId;
  const orgSlug = String(params.orgSlug || '').trim().toLowerCase();
  if (!UUID_RE.test(String(orgId || '')) || !SLUG_RE.test(orgSlug)) {
    return fail('Valid orgId (UUID) and orgSlug (2-32 lowercase chars) are required.');
  }

  const { data, error } = await getDb().rpc('provision_org_audit_tables', {
    p_org_slug: orgSlug,
    p_org_id: orgId,
    p_plan_tier: params.planTier || 'growth',
    p_industry: params.industry || 'general'
  });

  if (error) {
    return fail(`Could not provision P3 audit tables (${error.message}). Run supabase_p3_audit_setup.sql first.`);
  }
  return { success: true, ...(data || {}) };
}

export async function runAuditProfileGet(params = {}) {
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);

  const supabase = getDb();
  const [docTypesRes, partiesRes, itemsRes, quota] = await Promise.all([
    supabase
      .from('audit_document_types')
      .select('id, organisation_id, code, display_name, flow, min_plan, field_schema, is_system, is_active')
      .or(`organisation_id.is.null,organisation_id.eq.${ctx.orgId}`),
    supabase.from('audit_master_parties').select('*').eq('organisation_id', ctx.orgId),
    supabase.from('audit_master_items').select('*').eq('organisation_id', ctx.orgId),
    computeQuotaSummary(ctx.orgId, ctx.profile.plan_tier, ctx.profile.settings)
  ]);

  const docTypes = (docTypesRes.data || []).filter(
    (dt) => dt.organisation_id === null || dt.organisation_id === ctx.orgId
  );

  return {
    success: true,
    p3Provisioned: ctx.p3Provisioned,
    org: { id: ctx.orgId, slug: ctx.orgSlug, name: ctx.org.organization_name },
    entities: ctx.entities,
    stockBooks: ctx.stockBooks,
    profile: ctx.profile,
    documentTypes: docTypes,
    masterParties: partiesRes.data || [],
    masterItems: itemsRes.data || [],
    quota
  };
}

export async function runAuditProfileSave(params = {}) {
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);
  const supabase = getDb();

  if (params.newEntity?.entity_code && params.newEntity?.legal_name) {
    const { error } = await supabase.from('audit_legal_entities').insert({
      organisation_id: ctx.orgId,
      entity_code: params.newEntity.entity_code,
      legal_name: params.newEntity.legal_name,
      tax_registration_no: params.newEntity.tax_registration_no || '',
      country_code: params.newEntity.country_code || 'IN',
      is_default: Boolean(params.newEntity.is_default)
    });
    if (error) return fail(`Could not add legal entity: ${error.message}`);
  }

  if (params.newStockBook?.book_code && params.newStockBook?.book_name) {
    const { error } = await supabase.from('audit_stock_books').insert({
      organisation_id: ctx.orgId,
      legal_entity_id: params.newStockBook.legal_entity_id || ctx.entityId,
      book_code: params.newStockBook.book_code,
      book_name: params.newStockBook.book_name,
      is_default: Boolean(params.newStockBook.is_default)
    });
    if (error) return fail(`Could not add stock book: ${error.message}`);
  }

  if (params.profilePatch && typeof params.profilePatch === 'object') {
    const nextPlan = params.profilePatch.plan_tier || ctx.profile.plan_tier || 'growth';
    const nextFlows = params.profilePatch.enabled_flows || {
      purchase: true,
      sales: nextPlan === 'enterprise'
    };

    const payload = {
      organisation_id: ctx.orgId,
      legal_entity_id: ctx.entityId,
      stock_book_id: ctx.stockBookId,
      profile_name: params.profilePatch.profile_name || ctx.profile.profile_name || 'Default Audit Profile',
      industry_vertical: params.profilePatch.industry_vertical || ctx.profile.industry_vertical || 'general',
      plan_tier: nextPlan,
      enabled_flows: nextFlows,
      item_schema: params.profilePatch.item_schema ?? ctx.profile.item_schema ?? [],
      unit_conversions: params.profilePatch.unit_conversions ?? ctx.profile.unit_conversions,
      approved_bill_to_locations: params.profilePatch.approved_bill_to_locations ?? ctx.profile.approved_bill_to_locations ?? [],
      approved_ship_to_locations: params.profilePatch.approved_ship_to_locations ?? ctx.profile.approved_ship_to_locations ?? [],
      tolerances: params.profilePatch.tolerances ?? ctx.profile.tolerances,
      risk_tier_rules: params.profilePatch.risk_tier_rules ?? ctx.profile.risk_tier_rules,
      gst_config: params.profilePatch.gst_config ?? ctx.profile.gst_config,
      n8n_webhook_url: params.profilePatch.n8n_webhook_url ?? ctx.profile.n8n_webhook_url ?? '',
      settings: params.profilePatch.settings
        ? { ...(ctx.profile.settings || {}), ...params.profilePatch.settings }
        : (ctx.profile.settings || {}),
      updated_at: new Date().toISOString()
    };

    if (ctx.profile?.id) {
      const { error } = await supabase.from('audit_profiles').update(payload).eq('id', ctx.profile.id);
      if (error) return fail(`Could not update profile: ${error.message}`);
    } else {
      const { error } = await supabase.from('audit_profiles').insert(payload);
      if (error) return fail(`Could not create profile: ${error.message}`);
    }
  }

  if (Array.isArray(params.deleteCustomDocTypeIds) && params.deleteCustomDocTypeIds.length > 0) {
    const { error } = await supabase
      .from('audit_document_types')
      .delete()
      .in('id', params.deleteCustomDocTypeIds)
      .eq('organisation_id', ctx.orgId);
    if (error) return fail(`Could not remove custom document type: ${error.message}`);
  }

  if (Array.isArray(params.customDocTypes) && params.customDocTypes.length > 0) {
    const dtRows = params.customDocTypes
      .filter((dt) => dt.code && dt.display_name)
      .map((dt) => {
        const code = String(dt.code).trim().toLowerCase().replace(/[^a-z0-9_]+/g, '_');
        const fullCode = code.startsWith('custom_') ? code : `custom_${code}`;
        return {
          organisation_id: ctx.orgId,
          code: fullCode,
          display_name: dt.display_name,
          flow: dt.flow || 'purchase',
          min_plan: dt.min_plan || 'growth',
          field_schema: Array.isArray(dt.field_schema) ? dt.field_schema : [],
          is_system: false,
          is_active: dt.is_active !== false
        };
      });
    if (dtRows.length > 0) {
      const { error } = await supabase.from('audit_document_types').upsert(dtRows, { onConflict: 'organisation_id,code' });
      if (error) return fail(`Could not save custom document types: ${error.message}`);
    }
  }

  if (Array.isArray(params.deleteMasterPartyIds) && params.deleteMasterPartyIds.length > 0) {
    const { error } = await supabase
      .from('audit_master_parties')
      .delete()
      .in('id', params.deleteMasterPartyIds)
      .eq('organisation_id', ctx.orgId);
    if (error) return fail(`Could not delete master party: ${error.message}`);
  }

  if (Array.isArray(params.masterParties) && params.masterParties.length > 0) {
    const updates = params.masterParties.filter((p) => Boolean(p.id));
    const inserts = params.masterParties.filter((p) => !p.id);

    if (updates.length > 0) {
      const results = await Promise.all(
        updates.map((p) => {
          const nextCustom = {
            ...(p.custom_fields && typeof p.custom_fields === 'object' ? p.custom_fields : {}),
            ...(p.contact_email !== undefined ? { contact_email: String(p.contact_email || '').trim() } : {}),
            ...(p.whatsapp_phone !== undefined ? { whatsapp_phone: String(p.whatsapp_phone || '').trim() } : {})
          };
          return supabase
            .from('audit_master_parties')
            .update({
              party_type: p.party_type || 'vendor',
              party_code: p.party_code || '',
              canonical_name: p.canonical_name,
              aliases: Array.isArray(p.aliases) ? p.aliases : [],
              tax_id: p.tax_id || '',
              pan: p.pan || '',
              payment_terms: p.payment_terms || '',
              is_approved: p.is_approved !== false,
              custom_fields: nextCustom,
              updated_at: new Date().toISOString()
            })
            .eq('id', p.id)
            .eq('organisation_id', ctx.orgId);
        })
      );
      const failed = results.find((r) => r.error);
      if (failed?.error) return fail(`Could not update master party: ${failed.error.message}`);
    }

    if (inserts.length > 0) {
      const rows = inserts.map((p) => ({
        organisation_id: ctx.orgId,
        legal_entity_id: ctx.entityId,
        party_type: p.party_type || 'vendor',
        party_code: p.party_code || '',
        canonical_name: p.canonical_name,
        aliases: Array.isArray(p.aliases) ? p.aliases : [],
        tax_id: p.tax_id || '',
        pan: p.pan || '',
        payment_terms: p.payment_terms || '',
        is_approved: p.is_approved !== false,
        custom_fields: {
          ...(p.custom_fields && typeof p.custom_fields === 'object' ? p.custom_fields : {}),
          ...(p.contact_email ? { contact_email: String(p.contact_email).trim() } : {}),
          ...(p.whatsapp_phone ? { whatsapp_phone: String(p.whatsapp_phone).trim() } : {})
        }
      }));
      const { error } = await supabase.from('audit_master_parties').insert(rows);
      if (error) return fail(`Could not save master parties: ${error.message}`);
    }
  }

  if (Array.isArray(params.deleteMasterItemIds) && params.deleteMasterItemIds.length > 0) {
    const { error } = await supabase
      .from('audit_master_items')
      .delete()
      .in('id', params.deleteMasterItemIds)
      .eq('organisation_id', ctx.orgId);
    if (error) return fail(`Could not delete master item: ${error.message}`);
  }

  if (Array.isArray(params.masterItems) && params.masterItems.length > 0) {
    const updates = params.masterItems.filter((it) => Boolean(it.id));
    const upserts = params.masterItems.filter((it) => !it.id);

    if (updates.length > 0) {
      const results = await Promise.all(
        updates.map((it) =>
          supabase
            .from('audit_master_items')
            .update({
              item_code: it.item_code,
              canonical_name: it.canonical_name,
              aliases: Array.isArray(it.aliases) ? it.aliases : [],
              classification_code: it.classification_code || '',
              default_unit: it.default_unit || 'KG',
              min_rate: it.min_rate ?? null,
              max_rate: it.max_rate ?? null,
              currency: it.currency || 'INR',
              specs: it.specs || {},
              updated_at: new Date().toISOString()
            })
            .eq('id', it.id)
            .eq('organisation_id', ctx.orgId)
        )
      );
      const failed = results.find((r) => r.error);
      if (failed?.error) return fail(`Could not update master item: ${failed.error.message}`);
    }

    if (upserts.length > 0) {
      const rows = upserts.map((it) => ({
        organisation_id: ctx.orgId,
        legal_entity_id: ctx.entityId,
        item_code: it.item_code,
        canonical_name: it.canonical_name,
        aliases: Array.isArray(it.aliases) ? it.aliases : [],
        classification_code: it.classification_code || '',
        default_unit: it.default_unit || 'KG',
        min_rate: it.min_rate ?? null,
        max_rate: it.max_rate ?? null,
        currency: it.currency || 'INR',
        specs: it.specs || {}
      }));
      const { error } = await supabase.from('audit_master_items').upsert(rows, { onConflict: 'organisation_id,item_code' });
      if (error) return fail(`Could not save master items: ${error.message}`);
    }
  }

  return runAuditProfileGet({ orgId: ctx.orgId, orgSlug: ctx.orgSlug, legalEntityId: ctx.entityId, stockBookId: ctx.stockBookId });
}

function buildLookupVariants(values = []) {
  const set = new Set();
  for (const val of values) {
    const raw = String(val || '').trim();
    if (!raw) continue;
    set.add(raw);
    set.add(raw.toUpperCase());
    set.add(raw.toLowerCase());
    const norm = normalizeIdentifier(raw);
    if (norm) set.add(norm);
  }
  return [...set];
}

async function fetchTargetedPriorEvidence(supabase, tbl, orgId, extractedDocs, extractedRefKey) {
  const rawDocNums = [];
  const rawTraceKeys = [];
  for (const d of extractedDocs) {
    const docNum = readExtractedDocRef(d);
    if (docNum) rawDocNums.push(docNum);
    const tk = d?.extracted_header?.traceability_key || d?.traceability_key;
    if (tk) rawTraceKeys.push(tk);
  }
  if (extractedRefKey) rawDocNums.push(extractedRefKey);

  const docNumCandidates = buildLookupVariants(rawDocNums);
  const traceKeyCandidates = buildLookupVariants(rawTraceKeys);

  const queries = [
    supabase
      .from(tbl.runs)
      .select('id, reference_key, audit_type, metadata')
      .eq('organisation_id', orgId)
      .order('created_at', { ascending: false })
      .limit(200)
  ];

  if (docNumCandidates.length > 0) {
    queries.push(
      supabase
        .from(tbl.docs)
        .select('id, audit_run_id, doc_type, doc_number, traceability_key')
        .eq('organisation_id', orgId)
        .in('doc_number', docNumCandidates)
    );
  }
  if (traceKeyCandidates.length > 0) {
    queries.push(
      supabase
        .from(tbl.docs)
        .select('id, audit_run_id, doc_type, doc_number, traceability_key')
        .eq('organisation_id', orgId)
        .in('traceability_key', traceKeyCandidates)
    );
  }

  const results = await Promise.all(queries);
  const freshPriorRuns = results[0]?.data || [];
  const docMap = new Map();
  for (let i = 1; i < results.length; i += 1) {
    for (const row of results[i]?.data || []) {
      docMap.set(row.id || `${row.doc_type}:${row.doc_number}:${row.traceability_key}`, row);
    }
  }
  return { freshPriorRuns, freshPriorDocs: [...docMap.values()] };
}

async function allocateCrossInstanceReferenceKey(supabase, orgId, runsTable, auditType, explicitRefKey) {
  const { data, error } = await supabase.rpc('allocate_audit_reference_key', {
    p_org_id: orgId,
    p_runs_table: runsTable,
    p_audit_type: auditType,
    p_explicit_ref: explicitRefKey || ''
  });
  if (!error && typeof data === 'string' && data.trim()) {
    return data.trim();
  }
  return null;
}

async function reservePageCredits(supabase, { orgId, pages, planTier }) {
  if (!pages || pages <= 0) {
    return { allowed: true, from_pool: 0, from_topup: 0, reservedPages: 0, rpcQuota: null };
  }
  let { data: rpcQuota, error } = await supabase.rpc('reserve_audit_page_credits', {
    p_org_id: orgId,
    p_pages: pages,
    p_plan_tier: planTier,
    p_product_code: 'P3'
  });

  // Fallback for databases that have consume_audit_page_credits but not reserve_audit_page_credits yet
  if (error || !rpcQuota || rpcQuota.allowed === undefined) {
    const consumeRes = await supabase.rpc('consume_audit_page_credits', {
      p_org_id: orgId,
      p_pages: pages,
      p_plan_tier: planTier,
      p_product_code: 'P3',
      p_run_id: null,
      p_doc_id: null
    });
    rpcQuota = consumeRes.data;
    error = consumeRes.error;
  }

  if (error || !rpcQuota || rpcQuota.allowed === undefined) {
    return { allowed: true, from_pool: 0, from_topup: 0, reservedPages: 0, rpcQuota: null };
  }

  if (rpcQuota.allowed === false) {
    return { allowed: false, from_pool: 0, from_topup: 0, reservedPages: 0, rpcQuota };
  }

  const fromPool =
    rpcQuota.from_pool !== undefined ? Number(rpcQuota.from_pool) : Math.max(0, Math.min(pages, Number(rpcQuota.pool_used || pages)));
  const fromTopup = rpcQuota.from_topup !== undefined ? Number(rpcQuota.from_topup) : Math.max(0, pages - fromPool);
  return { allowed: true, from_pool: fromPool, from_topup: fromTopup, reservedPages: pages, rpcQuota };
}

async function refundPageCredits(supabase, { orgId, fromPool, fromTopup, planTier, notes }) {
  const poolPages = Math.max(0, Number(fromPool || 0));
  const topupPages = Math.max(0, Number(fromTopup || 0));
  if (poolPages === 0 && topupPages === 0) return;

  const { data, error } = await supabase.rpc('refund_audit_page_credits', {
    p_org_id: orgId,
    p_from_pool: poolPages,
    p_from_topup: topupPages,
    p_plan_tier: planTier,
    p_product_code: 'P3',
    p_notes: notes || 'Refund unused/cancelled OCR reservation'
  });

  if (error || !data || data.pool_limit === undefined) {
    const period = new Date().toISOString().slice(0, 7);
    const caps = getPlanCapabilities(planTier);
    const inserts = [];
    if (poolPages > 0) {
      inserts.push({
        organisation_id: orgId,
        product_code: 'P3',
        unit_type: 'document_page',
        entry_type: 'adjustment',
        billing_period: period,
        pages_delta: poolPages,
        pool_limit: caps.monthlyPages,
        is_topup: false,
        notes: notes || 'Refund unused/cancelled OCR reservation'
      });
    }
    if (topupPages > 0) {
      inserts.push({
        organisation_id: orgId,
        product_code: 'P3',
        unit_type: 'document_page',
        entry_type: 'adjustment',
        billing_period: period,
        pages_delta: topupPages,
        pool_limit: caps.monthlyPages,
        is_topup: true,
        expires_at: new Date(Date.now() + 365 * 86400000).toISOString(),
        notes: notes || 'Refund unused/cancelled OCR reservation'
      });
    }
    if (inserts.length > 0) {
      await supabase.from('audit_usage_ledger').insert(inserts);
    }
  }
}

async function persistHeldQuotaRun({ supabase, ctx, tbl, auditType, sourceMode, explicitRefKey, docsForKey, quotaNeeded, rpcQuota, actor }) {
  const heldOutcome = await withOrgPersistLock(ctx.orgId, async () => {
    const [{ freshPriorDocs, freshPriorRuns }, rpcRef] = await Promise.all([
      fetchTargetedPriorEvidence(supabase, tbl, ctx.orgId, docsForKey, ''),
      allocateCrossInstanceReferenceKey(supabase, ctx.orgId, tbl.runs, auditType, explicitRefKey)
    ]);
    const keyMeta = resolveRunKeysAndDuplicates({
      explicitRefKey: rpcRef || explicitRefKey,
      auditType,
      extractedDocs: docsForKey,
      priorDocs: freshPriorDocs,
      priorRuns: freshPriorRuns
    });

    const { data: heldRun, error: heldErr } = await supabase
      .from(tbl.runs)
      .insert({
        organisation_id: ctx.orgId,
        legal_entity_id: ctx.entityId,
        stock_book_id: ctx.stockBookId,
        audit_type: auditType,
        reference_key: rpcRef || keyMeta.referenceKey,
        source_mode: sourceMode,
        overall_status: 'held_quota',
        risk_tier: 'medium',
        audit_score: 0,
        approval_status: 'pending',
        summary: `Held: monthly document-page quota exceeded (${rpcQuota.remaining} pages remaining, ${quotaNeeded} needed).`,
        metadata: {
          pending_documents_count: docsForKey.length,
          quota: rpcQuota,
          extracted_reference_key: keyMeta.extractedRefKey,
          extracted_doc_numbers: keyMeta.extractedDocNumbers,
          is_duplicate_extracted_key: keyMeta.isDuplicateExtractedKey
        }
      })
      .select('*')
      .single();

    if (!heldErr && heldRun) {
      await supabase.from(tbl.approvals).insert({
        organisation_id: ctx.orgId,
        legal_entity_id: ctx.entityId,
        stock_book_id: ctx.stockBookId,
        audit_run_id: heldRun.id,
        event_type: 'quota_held',
        decision: 'info',
        actor_id: actor?.id || 'system',
        actor_name: actor?.name || 'System',
        comments: 'Audit held pending document-page top-up or monthly reset.',
        payload: rpcQuota
      });
    }
    return { heldRun, referenceKey: rpcRef || keyMeta.referenceKey };
  });

  await pushInternalAlerts({
    supabase,
    profile: ctx.profile,
    orgId: ctx.orgId,
    orgSlug: ctx.orgSlug,
    orgName: ctx.org?.organization_name || '',
    actorEmail: actor?.email || '',
    alertsToAdd: [
      {
        alert_type: 'quota_held',
        severity: 'critical',
        title: `Audit Held (Quota Exhausted): ${heldOutcome.referenceKey}`,
        message: `Inbound ${auditType} run (${quotaNeeded} page(s)) was held with ${rpcQuota.remaining} page(s) remaining. Add a top-up pack to continue OCR.`,
        run_id: heldOutcome.heldRun?.id || null
      }
    ]
  });

  return {
    success: false,
    held: true,
    error: 'Document page quota reached. Inbound audit has been held (not discarded) until reset or top-up.',
    quota: rpcQuota,
    run: heldOutcome.heldRun || null
  };
}

/**
 * Ingest documents (from UI upload, manual entry, CSV/XLSX, or n8n webhook) and run audit verification.
 */
export async function runAuditExecute(params = {}, context = {}) {
  const abortSignal = context?.signal || params.signal;
  if (abortSignal?.aborted) {
    return { success: false, cancelled: true, error: 'Audit extraction cancelled.' };
  }
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);

  const auditType = String(params.auditType || 'purchase').toLowerCase();
  if (!['purchase', 'sales'].includes(auditType)) return fail('auditType must be "purchase" or "sales".');

  const rawDocs = Array.isArray(params.documents) ? params.documents : [];
  if (rawDocs.length === 0) return fail('At least one document is required to run an audit.');

  const planTier = ctx.profile.plan_tier || 'growth';
  const access = validatePlanAccess(planTier, auditType, rawDocs);
  if (!access.allowed) return fail(access.error);

  const supabase = getDb();
  const tbl = orgTables(ctx.orgSlug);
  const sourceMode = String(params.sourceMode || rawDocs[0]?.source_mode || 'ocr').toLowerCase();
  const explicitRefKey = String(params.referenceKey || '').trim();

  // 1. Pre-check & reserve estimated page credits BEFORE spending any Anthropic OCR tokens
  const docInputs = rawDocs.map((d) => ({ ...d, source_mode: d.source_mode || sourceMode }));
  const preEstimatedPages = docInputs.reduce((acc, d) => acc + estimateDocumentPages(d), 0);

  let quotaResult = await computeQuotaSummary(ctx.orgId, planTier, ctx.profile.settings);
  let reservedFromPool = 0;
  let reservedFromTopup = 0;
  let reservedPages = 0;

  if (preEstimatedPages > 0) {
    const reservation = await reservePageCredits(supabase, {
      orgId: ctx.orgId,
      pages: preEstimatedPages,
      planTier
    });
    if (reservation.rpcQuota) {
      quotaResult = {
        ...quotaResult,
        ...reservation.rpcQuota,
        topup_ceiling_pages: quotaResult.topup_ceiling_pages
      };
    }
    if (!reservation.allowed) {
      return persistHeldQuotaRun({
        supabase,
        ctx,
        tbl,
        auditType,
        sourceMode,
        explicitRefKey,
        docsForKey: docInputs,
        quotaNeeded: preEstimatedPages,
        rpcQuota: reservation.rpcQuota,
        actor: params.actor
      });
    }
    reservedFromPool = reservation.from_pool;
    reservedFromTopup = reservation.from_topup;
    reservedPages = reservation.reservedPages;
  }

  const rollbackReservation = async (notes) => {
    if (reservedPages > 0) {
      await refundPageCredits(supabase, {
        orgId: ctx.orgId,
        fromPool: reservedFromPool,
        fromTopup: reservedFromTopup,
        planTier,
        notes
      });
      reservedFromPool = 0;
      reservedFromTopup = 0;
      reservedPages = 0;
    }
  };

  // 2. Load org-scoped schema + masters, download Storage-staged docs if needed, and run bounded-parallel OCR
  let docTypes = [];
  let masterParties = [];
  let masterItems = [];
  try {
    const [dtRes, partyRes, itemRes] = await Promise.all([
      supabase
        .from('audit_document_types')
        .select('code, display_name, flow, min_plan, field_schema, organisation_id, is_active')
        .or(`organisation_id.is.null,organisation_id.eq.${ctx.orgId}`),
      supabase
        .from('audit_master_parties')
        .select('id, party_type, party_code, canonical_name, aliases, tax_id, pan, approved_addresses, payment_terms, is_approved')
        .eq('organisation_id', ctx.orgId),
      supabase
        .from('audit_master_items')
        .select('id, item_code, canonical_name, aliases, classification_code, default_unit, min_rate, max_rate, currency, specs, is_active')
        .eq('organisation_id', ctx.orgId)
    ]);
    docTypes = dtRes.data || [];
    masterParties = partyRes.data || [];
    masterItems = itemRes.data || [];
  } catch (err) {
    await rollbackReservation('Refund on schema load error');
    return fail(`Could not load audit configuration: ${err?.message || 'Unknown error'}`);
  }

  let extractedDocs;
  try {
    const docParallelism = Number(process.env.AUDIT_DOC_PARALLELISM || 3);
    extractedDocs = await mapWithConcurrency(docInputs, docParallelism, async (rawDoc, idx) => {
      if (abortSignal?.aborted) {
        throw Object.assign(new Error('Audit extraction cancelled by user.'), { name: 'AbortError' });
      }
      let hydratedDoc = rawDoc;
      if (!rawDoc.fileBase64 && rawDoc.storage_path && String(rawDoc.source_mode).toLowerCase() !== 'manual') {
        const downloadedBase64 = await downloadOrgDocumentBase64(supabase, ctx.orgSlug, rawDoc.storage_path);
        hydratedDoc = { ...rawDoc, fileBase64: downloadedBase64 };
      }

      const dtSchema = docTypes.find(
        (dt) => dt.code === String(rawDoc.doc_type || '').toLowerCase() && (dt.organisation_id === ctx.orgId || dt.organisation_id === null)
      );
      try {
        const extracted = await extractAuditDocument({
          doc: hydratedDoc,
          fieldSchema: dtSchema?.field_schema || [],
          itemSchema: ctx.profile.item_schema || [],
          anthropicKey: params.anthropicKey,
          auditType,
          docTypeLabel: dtSchema?.display_name || '',
          signal: abortSignal
        });
        return { ...hydratedDoc, ...extracted };
      } catch (err) {
        if (abortSignal?.aborted || err?.name === 'AbortError') throw err;
        const label = dtSchema?.display_name || rawDoc.doc_type || `Document #${idx + 1}`;
        throw new Error(`${label}: ${err?.message || 'Document extraction failed.'}`);
      }
    });
  } catch (err) {
    const cancelled = Boolean(abortSignal?.aborted || err?.name === 'AbortError');
    await rollbackReservation(cancelled ? 'Refund on user cancellation' : 'Refund on extraction failure');
    if (cancelled) {
      return { success: false, cancelled: true, error: 'Audit extraction cancelled by user.' };
    }
    return fail(err?.message || 'Document extraction failed.');
  }

  if (abortSignal?.aborted) {
    await rollbackReservation('Refund on user cancellation');
    return { success: false, cancelled: true, error: 'Audit extraction cancelled by user.' };
  }

  // 3. Reconcile credit delta if extracted page count differs from pre-OCR estimate
  const totalPagesToCharge = extractedDocs.reduce((acc, d) => acc + (d.page_count || 0), 0);
  if (totalPagesToCharge > reservedPages) {
    const extraPages = totalPagesToCharge - reservedPages;
    const extraRes = await reservePageCredits(supabase, { orgId: ctx.orgId, pages: extraPages, planTier });
    if (!extraRes.allowed) {
      await rollbackReservation('Refund pre-reserved pages after multi-page quota exceed');
      return persistHeldQuotaRun({
        supabase,
        ctx,
        tbl,
        auditType,
        sourceMode,
        explicitRefKey,
        docsForKey: extractedDocs,
        quotaNeeded: totalPagesToCharge,
        rpcQuota: extraRes.rpcQuota,
        actor: params.actor
      });
    }
    if (extraRes.rpcQuota) {
      quotaResult = {
        ...quotaResult,
        ...extraRes.rpcQuota,
        topup_ceiling_pages: quotaResult.topup_ceiling_pages
      };
    }
  } else if (reservedPages > totalPagesToCharge) {
    const refundTotal = reservedPages - totalPagesToCharge;
    const refundTopup = Math.min(refundTotal, reservedFromTopup);
    const refundPool = Math.min(refundTotal - refundTopup, reservedFromPool);
    await refundPageCredits(supabase, {
      orgId: ctx.orgId,
      fromPool: refundPool,
      fromTopup: refundTopup,
      planTier,
      notes: 'Refund over-estimated page reservation'
    });
    quotaResult = await computeQuotaSummary(ctx.orgId, planTier, ctx.profile.settings);
  }

  // 4. Dynamically ensure custom columns if custom_fields introduce new attributes
  const customColCandidates = [];
  for (const d of extractedDocs) {
    for (const [k, v] of Object.entries(d.custom_fields || {})) {
      if (!customColCandidates.some((c) => c.name === k)) {
        customColCandidates.push({ name: k, type: typeof v === 'number' ? 'NUMERIC' : 'TEXT' });
      }
    }
  }
  if (customColCandidates.length > 0) {
    await supabase.rpc('ensure_org_audit_columns', {
      p_table_name: tbl.docs,
      p_columns: customColCandidates
    });
  }

  // 5. Targeted prior lookup + cross-instance reference key allocation inside lock
  const persistOutcome = await withOrgPersistLock(ctx.orgId, async () => {
    const prelimRefKey = readExtractedDocRef(extractedDocs.find((d) => readExtractedDocRef(d)));
    const [{ freshPriorDocs, freshPriorRuns }, rpcRef] = await Promise.all([
      fetchTargetedPriorEvidence(supabase, tbl, ctx.orgId, extractedDocs, prelimRefKey),
      allocateCrossInstanceReferenceKey(supabase, ctx.orgId, tbl.runs, auditType, explicitRefKey)
    ]);

    const { evaluation, keyMeta } = evaluateDocsWithDuplicateCheck({
      explicitRefKey: rpcRef || explicitRefKey,
      auditType,
      planTier,
      profile: ctx.profile,
      docs: extractedDocs,
      masterParties,
      masterItems,
      priorDocs: freshPriorDocs,
      priorRuns: freshPriorRuns
    });
    const referenceKey = rpcRef || keyMeta.referenceKey;
    const {
      extractedRefKey,
      extractedDocNumbers,
      isDuplicateExtractedKey
    } = keyMeta;

    const { data: runRow, error: runErr } = await supabase
      .from(tbl.runs)
      .insert({
        organisation_id: ctx.orgId,
        legal_entity_id: ctx.entityId,
        stock_book_id: ctx.stockBookId,
        audit_type: auditType,
        reference_key: referenceKey,
        source_mode: sourceMode,
        overall_status: evaluation.overall_status,
        risk_tier: evaluation.risk_tier,
        audit_score: evaluation.audit_score,
        approval_status: evaluation.required_approval_levels > 1 ? 'pending_l1' : 'pending',
        required_approval_levels: evaluation.required_approval_levels,
        current_approval_level: 0,
        missing_documents: evaluation.missing_documents,
        summary: evaluation.summary,
        ai_recommendation: evaluation.ai_recommendation,
        p4_handoff_ready: false,
        p4_traceability_key: evaluation.p4_traceability_key,
        metadata: {
          extracted_reference_key: extractedRefKey,
          extracted_doc_numbers: extractedDocNumbers,
          is_duplicate_extracted_key: isDuplicateExtractedKey
        }
      })
      .select('*')
      .single();

    if (runErr) return { error: `Could not save audit run: ${runErr.message}` };

    const docRowsToInsert = await Promise.all(
      extractedDocs.map(async (d) => {
        let storagePath = d.storage_path || '';
        if (!storagePath && d.fileBase64) {
          storagePath = await uploadOrgDocumentToStorage(supabase, {
            orgSlug: ctx.orgSlug,
            auditType,
            runId: runRow.id,
            docType: d.doc_type,
            fileName: d.fileName,
            mimeType: d.mimeType,
            fileBase64: d.fileBase64
          });
        }
        return {
          organisation_id: ctx.orgId,
          legal_entity_id: ctx.entityId,
          stock_book_id: ctx.stockBookId,
          audit_run_id: runRow.id,
          doc_type: d.doc_type,
          doc_number: String(d.extracted_header?.doc_number || d.extracted_header?.invoice_number || ''),
          doc_date: normalizeDate(d.extracted_header?.doc_date),
          party_name: String(d.extracted_header?.party_name || ''),
          party_tax_id: String(d.extracted_header?.party_tax_id || ''),
          traceability_key: String(d.extracted_header?.traceability_key || ''),
          total_amount: toNumber(d.extracted_header?.total_amount),
          currency: String(d.extracted_header?.currency || ctx.org.currency || 'INR'),
          source_mode: d.source_mode,
          file_name: d.fileName || '',
          storage_path: storagePath,
          page_count: d.page_count || 0,
          ocr_confidence: d.ocr_confidence,
          extracted_header: d.extracted_header || {},
          line_items: d.line_items || [],
          source_data: d.source_data || {},
          custom_fields: d.custom_fields || {},
          is_correction: false,
          created_by: params.actor?.name || 'system'
        };
      })
    );

    const { data: insertedDocs, error: docErr } = await supabase.from(tbl.docs).insert(docRowsToInsert).select('*');
    if (docErr) return { error: `Could not save audit documents: ${docErr.message}` };

    if (evaluation.checks.length > 0) {
      await supabase.from(tbl.checks).insert(
        evaluation.checks.map((c) => ({
          organisation_id: ctx.orgId,
          audit_run_id: runRow.id,
          ...c
        }))
      );
    }

    if (evaluation.exceptions.length > 0) {
      await insertExceptionsSafe(
        supabase,
        tbl.exceptions,
        evaluation.exceptions.map((e) => ({
          organisation_id: ctx.orgId,
          legal_entity_id: ctx.entityId,
          stock_book_id: ctx.stockBookId,
          audit_run_id: runRow.id,
          document_id: e.document_id || null,
          exception_type: e.exception_type,
          severity: e.severity,
          title: e.title,
          description: e.description || '',
          ai_suggested_action: e.ai_suggested_action || {},
          resolution_status: 'open'
        }))
      );
    }

    await supabase.from(tbl.approvals).insert({
      organisation_id: ctx.orgId,
      legal_entity_id: ctx.entityId,
      stock_book_id: ctx.stockBookId,
      audit_run_id: runRow.id,
      event_type: sourceMode === 'manual' ? 'manual_entered' : 'ocr_extracted',
      decision: 'info',
      approval_level: 0,
      risk_tier: evaluation.risk_tier,
      actor_id: params.actor?.id || 'system',
      actor_name: params.actor?.name || 'System',
      actor_role: params.actor?.role || 'operator',
      comments: `Audit evaluated (${evaluation.overall_status}, score ${evaluation.audit_score}%).`,
      payload: { doc_count: insertedDocs?.length || 0, pages_charged: totalPagesToCharge }
    });

    return { referenceKey, evaluation, runRow, insertedDocs };
  });

  if (persistOutcome.error) return fail(persistOutcome.error);
  const { referenceKey, evaluation, runRow, insertedDocs } = persistOutcome;

  // 6. Push internal alerts (exceptions, 80% quota, pending approval) + fire outbound webhook
  const alertsToQueue = [];
  if (quotaResult.alert_80_pct) {
    alertsToQueue.push({
      alert_type: quotaResult.remaining === 0 ? 'quota_100' : 'quota_80',
      severity: quotaResult.remaining === 0 ? 'critical' : 'warning',
      title: quotaResult.remaining === 0 ? 'Monthly Page Quota Reached (100%)' : `Page Quota Alert (${quotaResult.usage_pct}% used)`,
      message: `${quotaResult.pool_used} of ${quotaResult.pool_limit} monthly pages used (${quotaResult.remaining} remaining).`,
      run_id: runRow.id
    });
  }
  const criticalExcs = evaluation.exceptions.filter((e) => e.severity === 'critical' || e.severity === 'mismatch');
  if (criticalExcs.length > 0) {
    alertsToQueue.push({
      alert_type: 'exception',
      severity: criticalExcs.some((e) => e.severity === 'critical') ? 'critical' : 'warning',
      title: `${criticalExcs.length} Exception(s) on ${referenceKey}`,
      message: criticalExcs[0].title || evaluation.summary,
      run_id: runRow.id
    });
  }
  if (evaluation.required_approval_levels > 1 || evaluation.overall_status !== 'match') {
    alertsToQueue.push({
      alert_type: 'approval_pending',
      severity: 'info',
      title: `Approval Required: ${referenceKey}`,
      message: `Awaiting L1/${evaluation.required_approval_levels} review (${evaluation.risk_tier} risk).`,
      run_id: runRow.id
    });
  }
  const clientAlertEmail = await resolveOrgOwnerEmail(supabase, ctx.orgId, ctx.profile, params.actor?.email || '');
  await pushInternalAlerts({
    supabase,
    profile: ctx.profile,
    orgId: ctx.orgId,
    orgSlug: ctx.orgSlug,
    orgName: ctx.org?.organization_name || '',
    actorEmail: clientAlertEmail,
    alertsToAdd: alertsToQueue
  });

  const n8nResult = await dispatchN8nWebhook(resolveOrgWebhookUrl(ctx, 'internal'), {
    event: 'audit_completed',
    sender_mode: 'platform',
    audit_type: auditType,
    org_id: ctx.orgId,
    org_slug: ctx.orgSlug,
    org_name: ctx.org?.organization_name || '',
    recipient_email: clientAlertEmail,
    tables: tbl,
    run: runRow,
    documents: insertedDocs || [],
    checks: evaluation.checks,
    exceptions: evaluation.exceptions,
    quota: quotaResult
  });

  return {
    success: true,
    run: runRow,
    documents: insertedDocs || [],
    checks: evaluation.checks,
    exceptions: evaluation.exceptions,
    quota: quotaResult,
    n8n: n8nResult
  };
}

export async function runAuditDashboard(params = {}) {
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);

  const supabase = getDb();
  const tbl = orgTables(ctx.orgSlug);
  const runLimit = Math.min(Math.max(Number(params.limit || 200), 1), 500);
  const excLimit = Math.min(Math.max(Number(params.exceptionLimit || 200), 1), 500);

  const RUN_COLS =
    'id, organisation_id, legal_entity_id, stock_book_id, audit_type, reference_key, source_mode, overall_status, risk_tier, audit_score, approval_status, required_approval_levels, current_approval_level, missing_documents, summary, ai_recommendation, p4_handoff_ready, p4_traceability_key, metadata, created_at, updated_at';
  const EXC_COLS =
    'id, organisation_id, legal_entity_id, stock_book_id, audit_run_id, document_id, exception_type, severity, title, description, ai_suggested_action, resolution_status, resolved_by, resolution_note, resolved_at, created_at';

  let runsQuery = supabase
    .from(tbl.runs)
    .select(RUN_COLS)
    .eq('organisation_id', ctx.orgId)
    .order('created_at', { ascending: false })
    .limit(runLimit);
  if (params.auditType) runsQuery = runsQuery.eq('audit_type', params.auditType);
  if (params.statusFilter) runsQuery = runsQuery.eq('overall_status', params.statusFilter);

  const excQuery = supabase
    .from(tbl.exceptions)
    .select(EXC_COLS)
    .eq('organisation_id', ctx.orgId)
    .order('created_at', { ascending: false })
    .limit(excLimit);

  const [runsRes, excRes, statsRpc, quota, alerts] = await Promise.all([
    runsQuery,
    excQuery,
    supabase.rpc('get_audit_dashboard_stats', {
      p_org_id: ctx.orgId,
      p_runs_table: tbl.runs,
      p_exceptions_table: tbl.exceptions
    }),
    computeQuotaSummary(ctx.orgId, ctx.profile.plan_tier, ctx.profile.settings),
    loadOrgAlerts(supabase, ctx.orgId, ctx.profile)
  ]);

  if (runsRes.error) return fail(`Could not load P3 dashboard: ${runsRes.error.message}`);

  let runs = runsRes.data || [];
  if (params.search) {
    const q = String(params.search).toLowerCase();
    runs = runs.filter(
      (r) =>
        String(r.reference_key || '').toLowerCase().includes(q) ||
        String(r.metadata?.extracted_reference_key || '').toLowerCase().includes(q) ||
        String(r.p4_traceability_key || '').toLowerCase().includes(q) ||
        String(r.summary || '').toLowerCase().includes(q)
    );
  }

  const exceptions = excRes.data || [];
  let metrics;
  if (!statsRpc.error && statsRpc.data && statsRpc.data.total_audits !== undefined) {
    metrics = statsRpc.data;
  } else {
    const [rTotal, rMatch, rPartial, rMismatch, rCrit, rHeld, rOpenExc] = await Promise.all([
      supabase.from(tbl.runs).select('id', { count: 'exact', head: true }).eq('organisation_id', ctx.orgId),
      supabase.from(tbl.runs).select('id', { count: 'exact', head: true }).eq('organisation_id', ctx.orgId).eq('overall_status', 'match'),
      supabase.from(tbl.runs).select('id', { count: 'exact', head: true }).eq('organisation_id', ctx.orgId).eq('overall_status', 'partial_match'),
      supabase.from(tbl.runs).select('id', { count: 'exact', head: true }).eq('organisation_id', ctx.orgId).eq('overall_status', 'mismatch'),
      supabase.from(tbl.runs).select('id', { count: 'exact', head: true }).eq('organisation_id', ctx.orgId).eq('overall_status', 'critical'),
      supabase.from(tbl.runs).select('id', { count: 'exact', head: true }).eq('organisation_id', ctx.orgId).eq('overall_status', 'held_quota'),
      supabase.from(tbl.exceptions).select('id', { count: 'exact', head: true }).eq('organisation_id', ctx.orgId).eq('resolution_status', 'open')
    ]);
    const allRuns = runsRes.data || [];
    metrics = {
      total_audits: rTotal.count ?? allRuns.length,
      passed_audits: rMatch.count ?? allRuns.filter((r) => r.overall_status === 'match').length,
      issues_audits: (rPartial.count ?? 0) + (rMismatch.count ?? 0),
      critical_audits: rCrit.count ?? allRuns.filter((r) => r.overall_status === 'critical').length,
      held_quota_audits: rHeld.count ?? allRuns.filter((r) => r.overall_status === 'held_quota').length,
      pending_approvals: allRuns.filter((r) => !['approved', 'rejected'].includes(r.approval_status)).length,
      open_exceptions: rOpenExc.count ?? exceptions.filter((e) => e.resolution_status === 'open').length
    };
  }

  return {
    success: true,
    org: { id: ctx.orgId, slug: ctx.orgSlug, name: ctx.org.organization_name },
    profile: ctx.profile,
    metrics,
    runs,
    exceptions,
    alerts,
    quota
  };
}

export async function runAuditRunDetail(params = {}) {
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);
  if (!params.runId) return fail('runId is required.');

  const supabase = getDb();
  const tbl = orgTables(ctx.orgSlug);
  const [runRes, docsRes, checksRes, excRes, apprRes, gstRes] = await Promise.all([
    supabase.from(tbl.runs).select('*').eq('id', params.runId).limit(1).single(),
    supabase.from(tbl.docs).select('*').eq('audit_run_id', params.runId),
    supabase.from(tbl.checks).select('*').eq('audit_run_id', params.runId),
    supabase.from(tbl.exceptions).select('*').eq('audit_run_id', params.runId),
    supabase.from(tbl.approvals).select('*').eq('audit_run_id', params.runId),
    supabase.from(tbl.gst).select('*').eq('audit_run_id', params.runId)
  ]);

  if (runRes.error || !runRes.data) return fail('Audit run not found.');

  const allDocs = docsRes.data || [];
  const effectiveDocuments = getEffectiveDocuments(allDocs);
  const counterpartyContact = await resolveCounterpartyContact(supabase, ctx.orgId, effectiveDocuments);

  return {
    success: true,
    run: runRes.data,
    documents: allDocs,
    effectiveDocuments,
    checks: checksRes.data || [],
    exceptions: excRes.data || [],
    approvals: apprRes.data || [],
    gst: gstRes.data || [],
    counterpartyContact,
    webhookActive: Boolean(resolveOrgWebhookUrl(ctx))
  };
}

async function insertExceptionsSafe(supabase, tableName, rows = []) {
  if (!Array.isArray(rows) || rows.length === 0) return;
  const { error } = await supabase.from(tableName).insert(rows);
  if (!error) return;
  if (/exception_type_check|check constraint/i.test(String(error.message || ''))) {
    const safeRows = rows.map((r) =>
      r.exception_type === 'duplicate_extracted_key'
        ? { ...r, exception_type: 'duplicate_traceability_key' }
        : r
    );
    const { error: retryErr } = await supabase.from(tableName).insert(safeRows);
    if (retryErr) {
      console.warn(`[P3 Exceptions] Insert failed on ${tableName}: ${retryErr.message}`);
    }
    return;
  }
  console.warn(`[P3 Exceptions] Insert failed on ${tableName}: ${error.message}`);
}

/**
 * Append-only document correction: creates a new document row beside the original (supersedes_document_id)
 * and re-runs verification checks across the latest effective documents.
 */
export async function runAuditCorrectDocument(params = {}, context = {}) {
  const abortSignal = context?.signal || params.signal;
  if (abortSignal?.aborted) {
    return { success: false, cancelled: true, error: 'Correction cancelled.' };
  }
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);
  if (!params.runId || !params.originalDocumentId) return fail('runId and originalDocumentId are required.');

  const supabase = getDb();
  const tbl = orgTables(ctx.orgSlug);
  const planTier = ctx.profile.plan_tier || 'growth';

  const [{ data: runRow }, { data: allDocs }, { data: masterParties }, { data: masterItems }, { data: docTypes }] = await Promise.all([
    supabase.from(tbl.runs).select('*').eq('id', params.runId).limit(1).single(),
    supabase.from(tbl.docs).select('*').eq('audit_run_id', params.runId),
    supabase.from('audit_master_parties').select('*').eq('organisation_id', ctx.orgId),
    supabase.from('audit_master_items').select('*').eq('organisation_id', ctx.orgId),
    supabase
      .from('audit_document_types')
      .select('code, display_name, field_schema, organisation_id')
      .or(`organisation_id.is.null,organisation_id.eq.${ctx.orgId}`)
  ]);

  if (!runRow) return fail('Audit run not found.');
  const origDoc = (allDocs || []).find((d) => d.id === params.originalDocumentId);
  if (!origDoc) return fail('Original document not found in this audit run.');

  const hasReplacementFile = Boolean(params.storage_path || params.fileBase64 || (params.rawText && String(params.rawText).trim()));
  let mergedHeader = { ...(origDoc.extracted_header || {}), ...(params.correctedFields || {}) };
  let mergedCustom = { ...(origDoc.custom_fields || {}), ...(params.correctedCustomFields || {}) };
  let nextLineItems = params.lineItems || origDoc.line_items || [];
  let nextSourceData = origDoc.source_data || {};
  let nextFileName = origDoc.file_name;
  let nextStoragePath = origDoc.storage_path;
  let nextSourceMode = 'manual';
  let nextPageCount = 0;
  let nextConfidence = 1.0;

  if (hasReplacementFile) {
    const fileInput = {
      doc_type: origDoc.doc_type,
      source_mode: params.source_mode || 'ocr',
      fileName: params.fileName || origDoc.file_name || `${origDoc.doc_type}_corrected`,
      mimeType: params.mimeType || 'application/pdf',
      fileBase64: params.fileBase64 || '',
      storage_path: params.storage_path || '',
      page_count: params.page_count,
      rawText: params.rawText || ''
    };

    const estPages = estimateDocumentPages(fileInput);
    let reservedPool = 0;
    let reservedTopup = 0;
    let reservedTotal = 0;

    if (estPages > 0) {
      const resv = await reservePageCredits(supabase, { orgId: ctx.orgId, pages: estPages, planTier });
      if (!resv.allowed) {
        return fail('Document page quota reached. Add a top-up pack before running OCR on revised documents.');
      }
      reservedPool = resv.from_pool;
      reservedTopup = resv.from_topup;
      reservedTotal = resv.reservedPages;
    }

    try {
      if (!fileInput.fileBase64 && fileInput.storage_path) {
        fileInput.fileBase64 = await downloadOrgDocumentBase64(supabase, ctx.orgSlug, fileInput.storage_path);
      }
      const dtSchema = (docTypes || []).find(
        (dt) => dt.code === String(origDoc.doc_type || '').toLowerCase() && (dt.organisation_id === ctx.orgId || dt.organisation_id === null)
      );
      const extracted = await extractAuditDocument({
        doc: fileInput,
        fieldSchema: dtSchema?.field_schema || [],
        itemSchema: ctx.profile.item_schema || [],
        anthropicKey: params.anthropicKey,
        auditType: runRow.audit_type,
        docTypeLabel: dtSchema?.display_name || '',
        signal: abortSignal
      });

      const actualPages = extracted.page_count || 0;
      if (actualPages > reservedTotal) {
        const extraRes = await reservePageCredits(supabase, { orgId: ctx.orgId, pages: actualPages - reservedTotal, planTier });
        if (!extraRes.allowed) {
          await refundPageCredits(supabase, { orgId: ctx.orgId, fromPool: reservedPool, fromTopup: reservedTopup, planTier, notes: 'Refund on revised doc quota exceed' });
          return fail('Document page quota reached for revised multi-page file.');
        }
      } else if (reservedTotal > actualPages) {
        const diff = reservedTotal - actualPages;
        const rTop = Math.min(diff, reservedTopup);
        const rPool = Math.min(diff - rTop, reservedPool);
        await refundPageCredits(supabase, { orgId: ctx.orgId, fromPool: rPool, fromTopup: rTop, planTier, notes: 'Refund over-estimated revised doc pages' });
      }

      if (!fileInput.storage_path && fileInput.fileBase64) {
        nextStoragePath = await uploadOrgDocumentToStorage(supabase, {
          orgSlug: ctx.orgSlug,
          auditType: runRow.audit_type,
          runId: runRow.id,
          docType: origDoc.doc_type,
          fileName: fileInput.fileName,
          mimeType: fileInput.mimeType,
          fileBase64: fileInput.fileBase64
        });
      } else if (fileInput.storage_path) {
        nextStoragePath = fileInput.storage_path;
      }

      mergedHeader = { ...(extracted.extracted_header || {}), ...(params.correctedFields || {}) };
      mergedCustom = { ...(extracted.custom_fields || {}), ...(params.correctedCustomFields || {}) };
      nextLineItems = extracted.line_items || [];
      nextSourceData = extracted.source_data || {};
      nextFileName = fileInput.fileName;
      nextSourceMode = extracted.source_mode || 'ocr';
      nextPageCount = actualPages;
      nextConfidence = extracted.ocr_confidence ?? 1.0;
    } catch (err) {
      await refundPageCredits(supabase, {
        orgId: ctx.orgId,
        fromPool: reservedPool,
        fromTopup: reservedTopup,
        planTier,
        notes: 'Refund on failed revised document OCR'
      });
      if (abortSignal?.aborted || err?.name === 'AbortError') {
        return { success: false, cancelled: true, error: 'Revised document extraction cancelled.' };
      }
      return fail(`Could not extract revised ${origDoc.doc_type}: ${err?.message || 'Extraction failed'}`);
    }
  }

  const { data: newDoc, error: insErr } = await supabase
    .from(tbl.docs)
    .insert({
      organisation_id: ctx.orgId,
      legal_entity_id: origDoc.legal_entity_id,
      stock_book_id: origDoc.stock_book_id,
      audit_run_id: runRow.id,
      doc_type: origDoc.doc_type,
      doc_number: String(mergedHeader.doc_number || mergedHeader.invoice_number || origDoc.doc_number || ''),
      doc_date: normalizeDate(mergedHeader.doc_date) || origDoc.doc_date,
      party_name: String(mergedHeader.party_name || origDoc.party_name || ''),
      party_tax_id: String(mergedHeader.party_tax_id || origDoc.party_tax_id || ''),
      traceability_key: String(mergedHeader.traceability_key || origDoc.traceability_key || ''),
      total_amount: toNumber(mergedHeader.total_amount) ?? origDoc.total_amount,
      currency: String(mergedHeader.currency || origDoc.currency || 'INR'),
      source_mode: nextSourceMode,
      file_name: nextFileName,
      storage_path: nextStoragePath,
      page_count: nextPageCount,
      ocr_confidence: nextConfidence,
      extracted_header: mergedHeader,
      line_items: nextLineItems,
      source_data: nextSourceData,
      custom_fields: mergedCustom,
      supersedes_document_id: origDoc.id,
      is_correction: true,
      correction_reason: params.correctionReason || (hasReplacementFile ? 'Uploaded corrected document for re-verification' : 'Human-confirmed correction'),
      created_by: params.actor?.name || 'reviewer'
    })
    .select('*')
    .single();

  if (insErr) return fail(`Could not append correction entry: ${insErr.message}`);

  const effectiveDocs = getEffectiveDocuments([...(allDocs || []), newDoc]);
  const currentRunDocIds = new Set([...(allDocs || []), newDoc].map((d) => d.id).filter(Boolean));
  const prelimRefKey = readExtractedDocRef(newDoc) || readExtractedDocRef(effectiveDocs.find((d) => readExtractedDocRef(d)));
  const { freshPriorDocs, freshPriorRuns } = await fetchTargetedPriorEvidence(
    supabase,
    tbl,
    ctx.orgId,
    effectiveDocs,
    prelimRefKey
  );
  const otherPriorDocs = (freshPriorDocs || []).filter(
    (d) => d.audit_run_id !== runRow.id && !currentRunDocIds.has(d.id)
  );
  const otherPriorRuns = (freshPriorRuns || []).filter(
    (r) => r.id !== runRow.id && r.reference_key !== runRow.reference_key
  );

  const { evaluation, keyMeta } = evaluateDocsWithDuplicateCheck({
    explicitRefKey: runRow.reference_key,
    auditType: runRow.audit_type,
    planTier,
    profile: ctx.profile,
    docs: effectiveDocs,
    masterParties: masterParties || [],
    masterItems: masterItems || [],
    priorDocs: otherPriorDocs,
    priorRuns: otherPriorRuns
  });

  await supabase.from(tbl.checks).delete().eq('audit_run_id', runRow.id);
  if (evaluation.checks.length > 0) {
    await supabase.from(tbl.checks).insert(
      evaluation.checks.map((c) => ({ organisation_id: ctx.orgId, audit_run_id: runRow.id, ...c }))
    );
  }

  // Refresh open exceptions after re-verification while preserving acknowledged/dismissed decisions
  await supabase.from(tbl.exceptions).delete().eq('audit_run_id', runRow.id).eq('resolution_status', 'open');
  if (evaluation.exceptions.length > 0) {
    await insertExceptionsSafe(
      supabase,
      tbl.exceptions,
      evaluation.exceptions.map((e) => ({
        organisation_id: ctx.orgId,
        legal_entity_id: runRow.legal_entity_id,
        stock_book_id: runRow.stock_book_id,
        audit_run_id: runRow.id,
        document_id: e.document_id || null,
        exception_type: e.exception_type,
        severity: e.severity,
        title: e.title,
        description: e.description || '',
        ai_suggested_action: e.ai_suggested_action || {},
        resolution_status: 'open'
      }))
    );
  }

  const resetApprovalStatus = evaluation.required_approval_levels > 1 ? 'pending_l1' : 'pending';
  const nextRunMetadata = {
    ...(runRow.metadata || {}),
    extracted_reference_key: keyMeta.extractedRefKey || runRow.metadata?.extracted_reference_key || '',
    extracted_doc_numbers: keyMeta.extractedDocNumbers,
    is_duplicate_extracted_key: keyMeta.isDuplicateExtractedKey
  };
  const updatedPatch = {
    overall_status: evaluation.overall_status,
    risk_tier: evaluation.risk_tier,
    audit_score: evaluation.audit_score,
    required_approval_levels: evaluation.required_approval_levels,
    approval_status: resetApprovalStatus,
    current_approval_level: 0,
    p4_handoff_ready: false,
    summary: evaluation.summary,
    ai_recommendation: evaluation.ai_recommendation,
    p4_traceability_key: evaluation.p4_traceability_key,
    metadata: nextRunMetadata,
    updated_at: new Date().toISOString()
  };
  await supabase.from(tbl.runs).update(updatedPatch).eq('id', runRow.id);
  const updatedRun = { ...runRow, ...updatedPatch };

  await supabase.from(tbl.approvals).insert({
    organisation_id: ctx.orgId,
    legal_entity_id: runRow.legal_entity_id,
    stock_book_id: runRow.stock_book_id,
    audit_run_id: runRow.id,
    document_id: newDoc.id,
    event_type: 'correction_applied',
    decision: 'info',
    approval_level: 0,
    risk_tier: evaluation.risk_tier,
    actor_id: params.actor?.id || 'reviewer',
    actor_name: params.actor?.name || 'Reviewer',
    comments: params.correctionReason || (hasReplacementFile ? 'Uploaded corrected document and re-verified checks.' : 'Appended corrected document entry beside original.'),
    payload: {
      supersedes_document_id: origDoc.id,
      corrected_fields: params.correctedFields || {},
      replacement_file: hasReplacementFile ? nextFileName : null
    }
  });

  return { success: true, correctionDocument: newDoc, evaluation, approval_status: resetApprovalStatus, run: updatedRun };
}

function resolveOrgWebhookUrl(ctx, kind = 'reject') {
  const envUrl =
    kind === 'internal'
      ? process.env.AUDIT_INTERNAL_ALERT_WEBHOOK_URL || process.env.AUDIT_REJECT_WEBHOOK_URL
      : process.env.AUDIT_REJECT_WEBHOOK_URL || process.env.AUDIT_INTERNAL_ALERT_WEBHOOK_URL;
  return String(
    ctx?.profile?.n8n_webhook_url ||
      ctx?.org?.settings?.n8n_webhook_url ||
      envUrl ||
      process.env.VITE_N8N_WEBHOOK_URL ||
      ''
  ).trim();
}

function findMatchingPartyForDocs(docs = [], masterParties = []) {
  for (const d of docs) {
    const taxId = normalizeIdentifier(d.party_tax_id || d.extracted_header?.party_tax_id);
    if (taxId) {
      const m = masterParties.find((p) => normalizeIdentifier(p.tax_id) === taxId);
      if (m) return m;
    }
    const name = String(d.party_name || d.extracted_header?.party_name || '').trim();
    if (name) {
      const m = masterParties.find((p) => tokenSimilarity(p.canonical_name, name) >= 0.85);
      if (m) return m;
    }
  }
  return null;
}

async function resolveCounterpartyContact(supabase, orgId, docs = [], preloadedMasterParties = null) {
  const masterParties = Array.isArray(preloadedMasterParties)
    ? preloadedMasterParties
    : (
        await supabase
          .from('audit_master_parties')
          .select('id, party_type, canonical_name, tax_id, custom_fields')
          .eq('organisation_id', orgId)
      ).data || [];

  const matchedMaster = findMatchingPartyForDocs(docs, masterParties);
  const partyNames = [
    ...new Set(
      [
        matchedMaster?.canonical_name,
        ...docs.map((d) => d.party_name || d.extracted_header?.party_name || d.extracted_header?.supplier_name || d.extracted_header?.buyer_name)
      ]
        .map((s) => String(s || '').trim())
        .filter(Boolean)
    )
  ];

  const email = String(matchedMaster?.custom_fields?.contact_email || '').trim();
  const whatsapp = String(matchedMaster?.custom_fields?.whatsapp_phone || '').trim();
  const source = email || whatsapp ? 'audit_master_parties' : '';
  const partyName = matchedMaster?.canonical_name || partyNames[0] || '';
  const partyType = matchedMaster?.party_type || '';
  const partyTaxId = matchedMaster?.tax_id || String(docs[0]?.party_tax_id || '').trim();

  return {
    party_name: partyName || 'Counterparty',
    party_type: partyType,
    party_tax_id: partyTaxId,
    email,
    whatsapp_phone: whatsapp,
    source,
    matched_party_id: matchedMaster?.id || null
  };
}

async function upsertPartyContactInMasterParties({
  supabase,
  orgId,
  entityId,
  auditType,
  docs = [],
  masterParties = [],
  email = '',
  whatsapp = '',
  partyName = '',
  partyTaxId = ''
}) {
  const cleanEmail = String(email || '').trim();
  const cleanWhatsapp = String(whatsapp || '').trim();
  if (!supabase || !orgId || (!cleanEmail && !cleanWhatsapp)) return;

  const matched = findMatchingPartyForDocs(docs, masterParties);
  if (matched?.id) {
    const existingCustom =
      matched.custom_fields && typeof matched.custom_fields === 'object' ? matched.custom_fields : {};
    const nextEmail = cleanEmail || String(existingCustom.contact_email || '').trim();
    const nextWhatsapp = cleanWhatsapp || String(existingCustom.whatsapp_phone || '').trim();
    if (
      nextEmail === String(existingCustom.contact_email || '').trim() &&
      nextWhatsapp === String(existingCustom.whatsapp_phone || '').trim()
    ) {
      return;
    }
    const nextCustom = {
      ...existingCustom,
      ...(nextEmail ? { contact_email: nextEmail } : {}),
      ...(nextWhatsapp ? { whatsapp_phone: nextWhatsapp } : {})
    };
    const { error } = await supabase
      .from('audit_master_parties')
      .update({ custom_fields: nextCustom, updated_at: new Date().toISOString() })
      .eq('id', matched.id)
      .eq('organisation_id', orgId);
    if (!error) matched.custom_fields = nextCustom;
    return;
  }

  const cleanName = String(partyName || '').trim();
  const cleanTax = String(partyTaxId || '').trim();
  if ((!cleanName || cleanName === 'Counterparty') && !cleanTax) return;

  const row = {
    organisation_id: orgId,
    legal_entity_id: entityId || null,
    party_type: auditType === 'sales' ? 'customer' : 'vendor',
    party_code: '',
    canonical_name: cleanName && cleanName !== 'Counterparty' ? cleanName : cleanTax,
    aliases: [],
    tax_id: cleanTax,
    pan: '',
    payment_terms: '',
    is_approved: false,
    custom_fields: {
      ...(cleanEmail ? { contact_email: cleanEmail } : {}),
      ...(cleanWhatsapp ? { whatsapp_phone: cleanWhatsapp } : {})
    }
  };
  const { data: inserted, error } = await supabase
    .from('audit_master_parties')
    .insert(row)
    .select('id, party_type, canonical_name, tax_id, custom_fields')
    .limit(1)
    .single();
  if (!error && inserted) masterParties.push(inserted);
}

/**
 * Human Approve / Reject decision (append-only approval trail + required reject reason + counterparty alert).
 */
export async function runAuditDecide(params = {}) {
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);

  const decision = String(params.decision || '').toLowerCase();
  if (!['approve', 'reject'].includes(decision)) {
    return fail('decision must be approve or reject.');
  }

  const targetIds = Array.isArray(params.batchRunIds) && params.batchRunIds.length > 0
    ? params.batchRunIds
    : params.runId
      ? [params.runId]
      : [];
  if (targetIds.length === 0) return fail('runId or batchRunIds is required.');

  const rejectionReason = String(params.rejectionReason || params.comments || params.reviewerNote || '').trim();
  if (decision === 'reject' && !rejectionReason) {
    return fail('A rejection reason is required when rejecting an audit.');
  }

  const isBatch = Array.isArray(params.batchRunIds) && params.batchRunIds.length > 0;
  const supabase = getDb();
  const tbl = orgTables(ctx.orgSlug);
  const caps = getPlanCapabilities(ctx.profile.plan_tier);
  const results = [];

  let masterParties = [];
  if (decision === 'reject') {
    const { data: mpData } = await supabase
      .from('audit_master_parties')
      .select('id, party_type, canonical_name, tax_id, custom_fields')
      .eq('organisation_id', ctx.orgId);
    masterParties = mpData || [];
  }

  for (const id of targetIds) {
    const { data: runRow } = await supabase.from(tbl.runs).select('*').eq('id', id).limit(1).single();
    if (!runRow) return fail(`Audit run ${id} not found.`);

    if (isBatch && (!caps.batchCleanApproval || !runRow.ai_recommendation?.batch_approvable)) {
      return fail(`Run ${runRow.reference_key} is not eligible for clean known-vendor batch approval.`);
    }

    if (
      decision === 'approve' &&
      caps.multiLevelApproval &&
      runRow.risk_tier === 'high' &&
      !String(params.reviewerNote || params.comments || '').trim()
    ) {
      return fail('A reviewer note is mandatory before approving a high-risk Enterprise audit.');
    }

    let nextApprovalStatus = runRow.approval_status;
    let nextLevel = Number(runRow.current_approval_level || 0);
    const reqLevels = Number(runRow.required_approval_levels || 1);
    let eventType = 'approval_l1';
    let p4Ready = false;
    let nextMetadata = runRow.metadata || {};
    let rejectionCount = Number(runRow.metadata?.rejection_count || 0);
    let notificationSummary = null;

    if (decision === 'approve') {
      nextLevel = Math.min(reqLevels, nextLevel + 1);
      if (nextLevel >= reqLevels) {
        nextApprovalStatus = 'approved';
        p4Ready = runRow.audit_type === 'purchase' && runRow.overall_status !== 'critical' && Boolean(runRow.p4_traceability_key);
      } else {
        nextApprovalStatus = `pending_l${nextLevel + 1}`;
      }
      eventType = isBatch ? 'batch_approved' : `approval_l${Math.min(3, Math.max(1, nextLevel))}`;
    } else {
      nextApprovalStatus = 'rejected';
      eventType = 'rejected';
      const [{ data: priorAppr }, { data: runDocs }, { data: runChecks }, { data: runExcs }] = await Promise.all([
        supabase.from(tbl.approvals).select('id, event_type').eq('audit_run_id', runRow.id),
        supabase.from(tbl.docs).select('id, doc_type, doc_number, party_name, party_tax_id, supersedes_document_id').eq('audit_run_id', runRow.id),
        supabase.from(tbl.checks).select('check_label, status, variance_explanation').eq('audit_run_id', runRow.id),
        supabase.from(tbl.exceptions).select('exception_type, severity, title, description, resolution_status').eq('audit_run_id', runRow.id)
      ]);
      const priorRejectEvents = (priorAppr || []).filter((a) => a.event_type === 'rejected').length;
      rejectionCount = Math.max(Number(runRow.metadata?.rejection_count || 0), priorRejectEvents) + 1;
      nextMetadata = {
        ...(runRow.metadata || {}),
        rejection_count: rejectionCount,
        last_rejection_reason: rejectionReason,
        last_rejected_at: new Date().toISOString()
      };

      const effectiveDocs = getEffectiveDocuments(runDocs || []);
      const resolvedContact = await resolveCounterpartyContact(supabase, ctx.orgId, effectiveDocs, masterParties);
      const manualEmail = String(params.notifyParty?.email || '').trim();
      const manualWhatsapp = String(params.notifyParty?.whatsapp || '').trim();
      const partyEmail = manualEmail || resolvedContact.email || '';
      const partyWhatsapp = manualWhatsapp || resolvedContact.whatsapp_phone || '';
      const partyName = resolvedContact.party_name || effectiveDocs[0]?.party_name || 'Counterparty';
      if (manualEmail || manualWhatsapp) {
        await upsertPartyContactInMasterParties({
          supabase,
          orgId: ctx.orgId,
          entityId: runRow.legal_entity_id || ctx.entityId,
          auditType: runRow.audit_type,
          docs: effectiveDocs,
          masterParties,
          email: manualEmail,
          whatsapp: manualWhatsapp,
          partyName,
          partyTaxId: resolvedContact.party_tax_id || effectiveDocs[0]?.party_tax_id || ''
        });
      }
      const requestedChannels = Array.isArray(params.notifyParty?.channels) ? params.notifyParty.channels : ['email', 'whatsapp'];
      const channels = [
        requestedChannels.includes('email') && partyEmail ? 'email' : null,
        requestedChannels.includes('whatsapp') && partyWhatsapp ? 'whatsapp' : null
      ].filter(Boolean);

      const mismatches = (runChecks || []).filter((c) => c.status !== 'match');
      const openExceptions = (runExcs || []).filter((e) => e.resolution_status === 'open');
      const counterpartyWebhook = resolveOrgWebhookUrl(ctx);
      const senderChannels = await resolveOrgSenderChannels(supabase, ctx.orgId, ctx.org?.settings);

      // Direct Meta Cloud API WhatsApp dispatch (per-org WABA token or platform fallback +91 77385 58481)
      let whatsappDirect = null;
      const planTier = String(ctx.profile?.plan_tier || 'growth').toLowerCase();
      if (channels.includes('whatsapp') && partyWhatsapp) {
        const directSender = await resolveOrgWhatsappSender(supabase, ctx.orgId, planTier);
        if (directSender) {
          const auditLabel = runRow.audit_type === 'sales' ? 'Sales' : 'Purchase';
          const extRef = runRow.metadata?.extracted_reference_key ? ` (Ref: ${runRow.metadata.extracted_reference_key})` : '';
          const mismatchSummary = mismatches.length > 0
            ? mismatches
                .slice(0, 4)
                .map((m) => `• ${m.check_label || 'Check'}: ${m.variance_explanation || m.status}`)
                .join('\n')
            : 'See mismatch report';
          const waText = [
            `*${ctx.org.organization_name} · Audit Control*`,
            `❌ *${auditLabel} Audit Rejected (#${rejectionCount})*`,
            '',
            `Hello *${partyName}*,`,
            `• *Audit Ref:* ${runRow.reference_key}${extRef}`,
            `• *Reason:* ${rejectionReason}`,
            mismatches.length > 0 ? `\n*Mismatched Checks (${mismatches.length}):*\n${mismatchSummary}` : '',
            '',
            'Please share corrected documents so we can re-verify.'
          ]
            .filter(Boolean)
            .join('\n');

          whatsappDirect = await sendAuditWhatsappMessage({
            supabase,
            orgId: ctx.orgId,
            planTier,
            auditRunId: runRow.id,
            partyName,
            toPhone: partyWhatsapp,
            textBody: waText,
            templateName: 'p3_audit_rejected_v2',
            templateParams: [
              partyName,
              auditLabel,
              `${runRow.reference_key}${extRef}`,
              `Rejection #${rejectionCount}: ${rejectionReason}${
                mismatches.length > 0
                  ? ` (${mismatches
                      .slice(0, 2)
                      .map((m) => `${m.check_label || 'Check'}: ${m.variance_explanation || m.status}`)
                      .join('; ')})`
                  : ''
              }`
            ]
          });
        }
      }

      // Remove whatsapp from n8n webhook channels if Node Cloud API already handled delivery directly
      const webhookChannels = whatsappDirect?.sent ? channels.filter((c) => c !== 'whatsapp') : channels;
      const webhookRes =
        webhookChannels.length > 0
          ? await dispatchN8nWebhook(counterpartyWebhook, {
              event: 'audit_rejected',
              sender_mode: 'client',
              sender: senderChannels,
              audit_type: runRow.audit_type,
              org_id: ctx.orgId,
              org_slug: ctx.orgSlug,
              org_name: ctx.org.organization_name,
              run: {
                id: runRow.id,
                reference_key: runRow.reference_key,
                extracted_reference_key: runRow.metadata?.extracted_reference_key || '',
                overall_status: runRow.overall_status,
                audit_score: runRow.audit_score
              },
              rejection_reason: rejectionReason,
              rejection_count: rejectionCount,
              prior_rejections: rejectionCount - 1,
              channels: webhookChannels,
              whatsapp_dispatched_directly: Boolean(whatsappDirect?.sent),
              whatsapp_direct: whatsappDirect || undefined,
              recipient: {
                party_name: partyName,
                party_type: resolvedContact.party_type || (runRow.audit_type === 'sales' ? 'customer' : 'vendor'),
                party_tax_id: resolvedContact.party_tax_id || effectiveDocs[0]?.party_tax_id || '',
                email: partyEmail,
                whatsapp_phone: partyWhatsapp,
                contact_source: resolvedContact.source || 'manual'
              },
              mismatches,
              open_exceptions: openExceptions,
              timestamp: new Date().toISOString()
            })
          : { sent: false, skipped: true };

      const deliveredChannels = [
        webhookRes.sent && webhookChannels.includes('email') ? 'email' : null,
        whatsappDirect?.sent || (webhookRes.sent && webhookChannels.includes('whatsapp')) ? 'whatsapp' : null
      ].filter(Boolean);

      notificationSummary = {
        sent: Boolean(webhookRes.sent || whatsappDirect?.sent),
        skipped: Boolean((webhookRes.skipped || webhookChannels.length === 0) && !whatsappDirect?.sent && !whatsappDirect?.error),
        error: [webhookRes.error, whatsappDirect && !whatsappDirect.sent ? whatsappDirect.error : ''].filter(Boolean).join(' · '),
        channels,
        whatsapp_direct: whatsappDirect || null,
        recipient: { party_name: partyName, email: partyEmail, whatsapp_phone: partyWhatsapp }
      };

      await pushInternalAlerts({
        supabase,
        profile: ctx.profile,
        orgId: ctx.orgId,
        orgSlug: ctx.orgSlug,
        alertsToAdd: [
          {
            alert_type: 'audit_rejected',
            severity: 'warning',
            title: `Audit Rejected (#${rejectionCount}): ${runRow.reference_key}`,
            message: `${partyName}: ${rejectionReason}${deliveredChannels.length > 0 ? ` (Notified via ${deliveredChannels.join(' + ')})` : ''}`,
            run_id: runRow.id
          }
        ]
      });
    }

    await supabase
      .from(tbl.runs)
      .update({
        approval_status: nextApprovalStatus,
        current_approval_level: nextLevel,
        p4_handoff_ready: p4Ready,
        metadata: nextMetadata,
        updated_at: new Date().toISOString()
      })
      .eq('id', runRow.id);

    await supabase.from(tbl.approvals).insert({
      organisation_id: ctx.orgId,
      legal_entity_id: runRow.legal_entity_id,
      stock_book_id: runRow.stock_book_id,
      audit_run_id: runRow.id,
      event_type: eventType,
      decision,
      approval_level: nextLevel,
      risk_tier: runRow.risk_tier,
      reviewer_note: params.reviewerNote || (decision === 'reject' ? rejectionReason : ''),
      comments: params.comments || (decision === 'reject' ? rejectionReason : ''),
      actor_id: params.actor?.id || 'reviewer',
      actor_name: params.actor?.name || 'Reviewer',
      actor_role: params.actor?.role || 'manager',
      payload:
        decision === 'reject'
          ? {
              rejection_reason: rejectionReason,
              rejection_count: rejectionCount,
              prior_rejections: rejectionCount - 1,
              notification: notificationSummary
            }
          : {}
    });

    if (p4Ready) {
      await supabase.from(tbl.approvals).insert({
        organisation_id: ctx.orgId,
        legal_entity_id: runRow.legal_entity_id,
        stock_book_id: runRow.stock_book_id,
        audit_run_id: runRow.id,
        event_type: 'p4_handed_off',
        decision: 'info',
        approval_level: nextLevel,
        risk_tier: runRow.risk_tier,
        actor_id: 'system',
        actor_name: 'Platform Handoff',
        comments: `Approved purchase document ready for P4 lot creation (traceability key: ${runRow.p4_traceability_key}).`,
        payload: { p4_traceability_key: runRow.p4_traceability_key }
      });
    }

    results.push({
      id: runRow.id,
      approval_status: nextApprovalStatus,
      current_approval_level: nextLevel,
      p4_handoff_ready: p4Ready,
      ...(decision === 'reject' ? { rejection_count: rejectionCount, notification: notificationSummary } : {})
    });
  }

  return { success: true, results };
}

export async function runAuditResolveException(params = {}) {
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);
  const ids = Array.isArray(params.exceptionIds) && params.exceptionIds.length > 0
    ? [...new Set(params.exceptionIds.filter(Boolean))]
    : params.exceptionId
      ? [params.exceptionId]
      : [];
  if (ids.length === 0) return fail('exceptionId or exceptionIds is required.');

  const status = String(params.resolutionStatus || 'acknowledged').toLowerCase();
  if (!['open', 'acknowledged', 'corrected', 'dismissed'].includes(status)) {
    return fail('Invalid resolutionStatus.');
  }

  const tbl = orgTables(ctx.orgSlug);
  const { data, error } = await getDb()
    .from(tbl.exceptions)
    .update({
      resolution_status: status,
      resolved_by: params.actor?.name || 'reviewer',
      resolution_note: params.resolutionNote || '',
      resolved_at: new Date().toISOString()
    })
    .in('id', ids)
    .eq('organisation_id', ctx.orgId)
    .select('*');

  if (error) return fail(`Could not update exception: ${error.message}`);
  const rows = Array.isArray(data) ? data : data ? [data] : [];
  return { success: true, exception: rows[0] || null, exceptions: rows };
}

function normalizeGstInputRecord(rec = {}) {
  const invoiceNumber = String(rec.invoice_number || rec.inum || rec.invoice_no || rec.inv_number || '').trim();
  const gstin = String(rec.counterparty_gstin || rec.ctin || rec.gstin || rec.supplier_gstin || rec.recipient_gstin || '').trim();
  const invoiceDate = rec.invoice_date || rec.idt || rec.doc_date || null;
  const taxableValue = toNumber(rec.taxable_value ?? rec.txval ?? rec.taxable_amount);
  const explicitTax = toNumber(rec.tax_amount);
  const componentTax =
    explicitTax !== null
      ? explicitTax
      : [rec.iamt, rec.camt, rec.samt, rec.csamt, rec.igst, rec.cgst, rec.sgst, rec.cess]
          .map(toNumber)
          .filter((v) => v !== null)
          .reduce((a, b) => a + b, 0) || null;
  const totalValue = toNumber(rec.total_value ?? rec.val ?? rec.total_amount ?? rec.invoice_value);
  return { invoiceNumber, gstin, invoiceDate, taxableValue, taxAmount: componentTax, totalValue };
}

export async function runAuditGstReconcile(params = {}) {
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);
  const caps = getPlanCapabilities(ctx.profile.plan_tier);
  if (!caps.gstEnabled) return fail('GST (India) cross-check requires an Enterprise plan.');

  const returnType = params.returnType === 'GSTR-1' ? 'GSTR-1' : 'GSTR-2B';
  const filingPeriod = String(params.filingPeriod || '').trim() || new Date().toISOString().slice(0, 7);
  const sourceMethod = 'monthly_upload';
  const records = Array.isArray(params.records) ? params.records : [];
  if (records.length === 0) return fail('At least one GST record is required.');

  const supabase = getDb();
  const tbl = orgTables(ctx.orgSlug);
  const preferredDocType = returnType === 'GSTR-1' ? 'sales_invoice' : 'invoice';

  const normalizedInputs = records.map((rec) => ({ rec, norm: normalizeGstInputRecord(rec) }));
  const invCandidates = buildLookupVariants(normalizedInputs.map((x) => x.norm.invoiceNumber));

  let docsQuery = supabase
    .from(tbl.docs)
    .select('id, audit_run_id, doc_type, doc_number, party_tax_id, total_amount, supersedes_document_id')
    .eq('organisation_id', ctx.orgId)
    .in('doc_type', ['invoice', 'sales_invoice']);
  if (invCandidates.length > 0 && invCandidates.length <= 500) {
    docsQuery = docsQuery.in('doc_number', invCandidates);
  }
  const { data: docs } = await docsQuery;
  const effectiveDocs = getEffectiveDocuments(docs || []);

  // O(N) lookup map by normalized invoice number instead of O(N * M) filtering
  const docsByInvNorm = new Map();
  for (const d of effectiveDocs) {
    const key = normalizeIdentifier(d.doc_number);
    if (!key) continue;
    if (!docsByInvNorm.has(key)) docsByInvNorm.set(key, []);
    docsByInvNorm.get(key).push(d);
  }

  const rowsToInsert = normalizedInputs.map(({ rec, norm }) => {
    const invNorm = normalizeIdentifier(norm.invoiceNumber);
    const gstinNorm = normalizeIdentifier(norm.gstin);
    const invoiceDocs = docsByInvNorm.get(invNorm) || [];
    const matchedDoc = invoiceDocs.find((d) => d.doc_type === preferredDocType) || invoiceDocs[0] || null;

    let reconStatus = 'missing';
    const discrepancies = [];
    if (matchedDoc) {
      const docTaxId = normalizeIdentifier(matchedDoc.party_tax_id);
      const docTotal = toNumber(matchedDoc.total_amount);
      const gstTotal = norm.totalValue;
      if (gstinNorm && docTaxId && gstinNorm !== docTaxId) {
        discrepancies.push(`GSTIN differs: doc=${docTaxId}, ${returnType}=${gstinNorm}`);
      }
      if (docTotal !== null && gstTotal !== null && Math.abs(docTotal - gstTotal) > 2) {
        discrepancies.push(`Total differs: doc=${docTotal}, ${returnType}=${gstTotal}`);
      }
      reconStatus = discrepancies.length === 0 ? 'matched' : 'different';
    }

    return {
      organisation_id: ctx.orgId,
      legal_entity_id: ctx.entityId,
      audit_run_id: matchedDoc?.audit_run_id || null,
      return_type: returnType,
      filing_period: filingPeriod,
      source_method: sourceMethod,
      counterparty_gstin: norm.gstin,
      invoice_number: norm.invoiceNumber,
      invoice_date: normalizeDate(norm.invoiceDate),
      taxable_value: norm.taxableValue,
      tax_amount: norm.taxAmount,
      total_value: norm.totalValue,
      recon_status: reconStatus,
      discrepancies,
      raw_record: rec
    };
  });

  const { data: inserted, error } = await supabase.from(tbl.gst).insert(rowsToInsert).select('*');
  if (error) return fail(`Could not save GST reconciliation: ${error.message}`);

  return {
    success: true,
    summary: {
      total: inserted.length,
      matched: inserted.filter((r) => r.recon_status === 'matched').length,
      different: inserted.filter((r) => r.recon_status === 'different').length,
      missing: inserted.filter((r) => r.recon_status === 'missing').length
    },
    records: inserted
  };
}

export async function runAuditGstHistory(params = {}) {
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);
  const caps = getPlanCapabilities(ctx.profile.plan_tier);
  if (!caps.gstEnabled) {
    return { success: true, records: [], summary: { total: 0, matched: 0, different: 0, missing: 0 }, periods: [] };
  }

  const supabase = getDb();
  const tbl = orgTables(ctx.orgSlug);
  const { data, error } = await supabase
    .from(tbl.gst)
    .select('*')
    .eq('organisation_id', ctx.orgId)
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) return fail(`Could not load GST history: ${error.message}`);

  let records = data || [];
  if (params.returnType && params.returnType !== 'all') {
    records = records.filter((r) => r.return_type === params.returnType);
  }
  if (params.filingPeriod && params.filingPeriod !== 'all') {
    records = records.filter((r) => r.filing_period === params.filingPeriod);
  }

  const periods = [...new Set((data || []).map((r) => r.filing_period).filter(Boolean))].sort().reverse();
  return {
    success: true,
    periods,
    summary: {
      total: records.length,
      matched: records.filter((r) => r.recon_status === 'matched').length,
      different: records.filter((r) => r.recon_status === 'different').length,
      missing: records.filter((r) => r.recon_status === 'missing').length
    },
    records
  };
}

export async function runAuditAnalytics(params = {}) {
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);

  const supabase = getDb();
  const tbl = orgTables(ctx.orgSlug);
  const rowCap = Math.min(Math.max(Number(params.limit || 2000), 100), 5000);
  const [runsRes, docsRes, checksRes] = await Promise.all([
    supabase.from(tbl.runs).select('id, audit_type, overall_status, created_at').eq('organisation_id', ctx.orgId).order('created_at', { ascending: false }).limit(rowCap),
    supabase.from(tbl.docs).select('id, audit_run_id, party_name, supersedes_document_id').eq('organisation_id', ctx.orgId).order('created_at', { ascending: false }).limit(rowCap * 4),
    supabase.from(tbl.checks).select('category, status').eq('organisation_id', ctx.orgId).order('created_at', { ascending: false }).limit(rowCap * 5)
  ]);

  const runs = runsRes.data || [];
  const docs = getEffectiveDocuments(docsRes.data || []);
  const checks = checksRes.data || [];

  const total = runs.length;
  const passed = runs.filter((r) => r.overall_status === 'match').length;
  const successRatePct = total > 0 ? Number(((passed / total) * 100).toFixed(1)) : 0;

  // Supplier / party issue breakdown (feeds P5 analytics on Growth+)
  const runMap = new Map(runs.map((r) => [r.id, r]));
  const supplierStats = {};
  for (const doc of docs) {
    const party = doc.party_name || 'Unknown';
    const r = runMap.get(doc.audit_run_id);
    if (!r) continue;
    supplierStats[party] ||= { party, total_runs: new Set(), issue_runs: new Set(), critical_runs: new Set() };
    supplierStats[party].total_runs.add(r.id);
    if (r.overall_status !== 'match') supplierStats[party].issue_runs.add(r.id);
    if (r.overall_status === 'critical') supplierStats[party].critical_runs.add(r.id);
  }

  const supplierIssues = Object.values(supplierStats).map((s) => ({
    party: s.party,
    total_audits: s.total_runs.size,
    issue_audits: s.issue_runs.size,
    critical_audits: s.critical_runs.size
  }));

  const categoryBreakdown = {};
  for (const c of checks) {
    categoryBreakdown[c.category] ||= { category: c.category, total: 0, mismatches: 0 };
    categoryBreakdown[c.category].total++;
    if (c.status !== 'match') categoryBreakdown[c.category].mismatches++;
  }

  return {
    success: true,
    summary: {
      total_audits: total,
      passed_audits: passed,
      error_rate_pct: total > 0 ? Number((((total - passed) / total) * 100).toFixed(1)) : 0,
      success_rate_pct: successRatePct
    },
    supplierIssues,
    categoryBreakdown: Object.values(categoryBreakdown)
  };
}

export async function runAuditTestWebhook(params = {}) {
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);
  const url = String(params.webhookUrl || resolveOrgWebhookUrl(ctx) || '').trim();
  if (!/^https?:\/\//i.test(url)) return fail('Provide a valid http(s) n8n webhook URL.');
  if (!isSafeWebhookUrl(url)) return fail('Webhook URL points to a private, loopback, or restricted network host.');

  const res = await dispatchN8nWebhook(url, {
    event: 'audit_webhook_test',
    audit_type: 'purchase',
    org_id: ctx.orgId,
    org_slug: ctx.orgSlug,
    tables: orgTables(ctx.orgSlug),
    timestamp: new Date().toISOString()
  });

  if (!res.sent) return fail(res.error || `Webhook returned HTTP ${res.status}`);
  return { success: true, status: res.status };
}

export async function runAuditCreateUploadUrl(params = {}) {
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);

  const fileName = String(params.fileName || '').trim();
  if (!fileName) return fail('fileName is required.');
  const fileSizeBytes = Number(params.fileSizeBytes || 0);
  if (fileSizeBytes > 25 * 1024 * 1024) {
    return fail('File exceeds maximum allowed 25MB limit.');
  }

  const supabase = getDb();
  if (!supabase?.storage || typeof supabase.storage.from !== 'function') {
    return fail('Storage service unavailable.');
  }
  const ready = await ensureAuditStorageBucket(supabase);
  if (!ready) return fail('Could not prepare audit document storage bucket.');

  const bucketApi = supabase.storage.from(AUDIT_STORAGE_BUCKET);
  if (typeof bucketApi.createSignedUploadUrl !== 'function') {
    return fail('Direct signed upload is unavailable in this storage driver.');
  }

  const auditType = String(params.auditType || 'purchase').toLowerCase() === 'sales' ? 'sales' : 'purchase';
  const safeDocType = String(params.docType || 'doc').replace(/[^a-z0-9_]+/gi, '_').toLowerCase();
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(-80) || 'document';
  const storagePath = `org_${ctx.orgSlug}/${auditType}/uploads/${safeDocType}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${safeName}`;

  const { data, error } = await bucketApi.createSignedUploadUrl(storagePath);
  if (error || !data?.signedUrl) {
    return fail(error?.message || 'Could not generate signed upload URL.');
  }

  return {
    success: true,
    storagePath,
    signedUrl: data.signedUrl,
    token: data.token || ''
  };
}

export async function runAuditDocumentUrl(params = {}) {
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);
  const storagePath = String(params.storagePath || '').trim();
  if (!storagePath) return fail('storagePath is required.');
  if (!storagePath.startsWith(`org_${ctx.orgSlug}/`)) {
    return fail('Document does not belong to this organization.');
  }

  const supabase = getDb();
  if (!supabase?.storage || typeof supabase.storage.from !== 'function') {
    return fail('Storage service unavailable.');
  }

  const { data, error } = await supabase.storage
    .from(AUDIT_STORAGE_BUCKET)
    .createSignedUrl(storagePath, 3600);
  if (error || !data?.signedUrl) {
    return fail(error?.message || 'Could not generate signed URL for stored document.');
  }
  return { success: true, signedUrl: data.signedUrl, storagePath };
}

/**
 * Add a prepaid 12-month document-page top-up pack (enforcing admin-set top-up ceiling).
 */
export async function runAuditAddTopup(params = {}) {
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);
  const caps = getPlanCapabilities(ctx.profile.plan_tier);
  if (!caps.allowed) return fail('Top-up packs require an active Growth or Enterprise plan.');

  const pages = Math.round(Number(params.pages || 0));
  if (!Number.isFinite(pages) || pages <= 0) {
    return fail('Top-up page count must be a positive integer.');
  }

  const billingSecret = String(process.env.AUDIT_BILLING_SECRET || '').trim();
  const hasValidSecret = Boolean(billingSecret && params.billingSecret === billingSecret);
  const hasPaidProof = params.paymentVerified === true && String(params.paymentReference || '').trim().length >= 4;
  if (!hasValidSecret && !hasPaidProof) {
    return fail('Payment verification required: top-up packs are credited only after verified payment checkout or billing webhook.');
  }

  const supabase = getDb();
  const beforeQuota = await computeQuotaSummary(ctx.orgId, ctx.profile.plan_tier, ctx.profile.settings);
  if (
    beforeQuota.topup_ceiling_pages !== null &&
    beforeQuota.topup_ceiling_pages !== undefined &&
    beforeQuota.topup_remaining + pages > beforeQuota.topup_ceiling_pages
  ) {
    return fail(
      `Top-up ceiling exceeded: max ${beforeQuota.topup_ceiling_pages.toLocaleString()} top-up pages allowed (${beforeQuota.topup_remaining.toLocaleString()} currently active).`
    );
  }

  const period = new Date().toISOString().slice(0, 7);
  const expiresAt = new Date(Date.now() + 365 * 86400000).toISOString();
  const { error } = await supabase.from('audit_usage_ledger').insert({
    organisation_id: ctx.orgId,
    product_code: 'P3',
    unit_type: 'document_page',
    entry_type: 'topup_pack',
    billing_period: period,
    pages_delta: pages,
    pool_limit: caps.monthlyPages,
    is_topup: true,
    expires_at: expiresAt,
    notes: String(
      params.notes ||
        `Top-up pack (+${pages} pages, 12-month validity, ref: ${String(params.paymentReference || 'admin').trim()})`
    )
  });
  if (error) return fail(`Could not add top-up pack: ${error.message}`);

  const alerts = await pushInternalAlerts({
    supabase,
    profile: ctx.profile,
    orgId: ctx.orgId,
    orgSlug: ctx.orgSlug,
    alertsToAdd: [
      {
        alert_type: 'topup',
        severity: 'info',
        title: `Added +${pages.toLocaleString()} Top-Up Pages`,
        message: `12-month pack expires ${expiresAt.slice(0, 10)}. Used automatically after monthly pool.`
      }
    ]
  });

  const quota = await computeQuotaSummary(ctx.orgId, ctx.profile.plan_tier, ctx.profile.settings);
  return { success: true, quota, alerts };
}

/**
 * Mark P3 internal alerts read (either selected IDs or all).
 */
export async function runAuditAlertsRead(params = {}) {
  const ctx = await resolveOrgContext(params);
  if (ctx.error) return fail(ctx.error);
  const idList = Array.isArray(params.alertIds) ? params.alertIds.filter(Boolean) : [];
  const idSet = new Set(idList);
  const markAll = params.markAll === true || idSet.size === 0;
  const supabase = getDb();

  let q = supabase.from('audit_alerts').update({ read: true }).eq('organisation_id', ctx.orgId);
  if (!markAll && idList.length > 0) {
    q = q.in('id', idList);
  }
  const { error: alertErr } = await q;
  if (!alertErr) {
    const nextAlerts = await loadOrgAlerts(supabase, ctx.orgId, ctx.profile);
    return { success: true, alerts: nextAlerts };
  }
  if (!isMissingRelationErr(alertErr, 'audit_alerts')) {
    return fail(`Could not update alerts: ${alertErr.message}`);
  }

  return withOrgPersistLock(`alerts:${ctx.orgId}`, async () => {
    let baseSettings = ctx.profile?.settings || {};
    if (ctx.profile?.id) {
      const { data: freshProfile } = await supabase
        .from('audit_profiles')
        .select('settings')
        .eq('id', ctx.profile.id)
        .limit(1)
        .single();
      if (freshProfile?.settings && typeof freshProfile.settings === 'object') {
        baseSettings = freshProfile.settings;
      }
    }
    const existing = Array.isArray(baseSettings.internal_alerts) ? baseSettings.internal_alerts : [];
    const nextAlerts = existing.map((a) => (markAll || idSet.has(a.id) ? { ...a, read: true } : a));
    const nextSettings = { ...baseSettings, internal_alerts: nextAlerts };

    if (ctx.profile?.id) {
      const { error } = await supabase
        .from('audit_profiles')
        .update({ settings: nextSettings, updated_at: new Date().toISOString() })
        .eq('id', ctx.profile.id);
      if (error) return fail(`Could not update alerts: ${error.message}`);
    }
    return { success: true, alerts: nextAlerts };
  });
}
