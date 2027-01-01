/**
 * P3 Document Verification & Audit Control — Multi-Tenant WhatsApp Business API
 * (Meta Embedded Signup v4 + Cloud API + Templates + 24h Window + Webhooks).
 */
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { decryptToken, encryptToken } from './metaApi.mjs';
import { supabaseConfig } from './supabaseServer.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const META_TIMEOUT_MS = 15000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const OPT_OUT_KEYWORDS = new Set(['stop', 'unsubscribe', 'opt out', 'optout', 'cancel']);
const AUDIT_STORAGE_BUCKET = 'audit-documents';
const MAX_INBOUND_MEDIA_BYTES = 25 * 1024 * 1024;

let overrideClient = null;
let defaultClient = null;
let overrideFetch = null;

export function setWhatsappSupabaseClient(client) {
  overrideClient = client;
}

export function setWhatsappFetchImpl(fetchFn) {
  overrideFetch = fetchFn || null;
}

function getDb() {
  if (overrideClient) return overrideClient;
  if (!defaultClient) {
    const { url, key } = supabaseConfig();
    defaultClient = createClient(url, key, { auth: { persistSession: false } });
  }
  return defaultClient;
}

function getFetch() {
  return overrideFetch || globalThis.fetch;
}

export function getWhatsappEnv() {
  const appId = (process.env.WHATSAPP_META_APP_ID || '').trim();
  const appSecret = (process.env.WHATSAPP_META_APP_SECRET || '').trim();
  const configId = (process.env.WHATSAPP_META_CONFIG_ID || '').trim();
  const graphVersion = (
    process.env.WHATSAPP_META_GRAPH_VERSION ||
    process.env.META_GRAPH_API_VERSION ||
    'v27.0'
  ).trim();
  const verifyToken = (process.env.WHATSAPP_VERIFY_TOKEN || '').trim();
  const encryptionKey = (process.env.META_TOKEN_ENCRYPTION_KEY || '').trim();

  return {
    appId,
    appSecret,
    configId,
    graphVersion,
    verifyToken,
    encryptionKey
  };
}

export function isWhatsappPlanAllowed(planTier) {
  const norm = String(planTier || 'growth').trim().toLowerCase();
  return norm === 'growth' || norm === 'enterprise';
}

export const P3_WHATSAPP_TEMPLATES = [
  {
    name: 'p3_audit_rejected',
    category: 'UTILITY',
    language: 'en',
    components: [
      {
        type: 'BODY',
        text: 'Hello {{1}}, your {{2}} audit documents for {{3}} were rejected (Rejection #{{4}}). Reason: {{5}}. Issues: {{6}}. Please submit corrected documents for re-verification.',
        example: {
          body_text: [
            [
              'ABC Steels Pvt Ltd',
              'Purchase',
              'PUR-01 (INV-2026-0042)',
              '1',
              'Quantity and GSTIN mismatch across invoice and PO',
              'Quantity variance exceeded tolerance'
            ]
          ]
        }
      }
    ]
  },
  {
    name: 'p3_audit_status_update',
    category: 'UTILITY',
    language: 'en',
    components: [
      {
        type: 'BODY',
        text: 'Hello {{1}}, your {{2}} audit {{3}} status is now {{4}}. Details: {{5}}. Open your portal to review.',
        example: {
          body_text: [
            [
              'ABC Steels Pvt Ltd',
              'Purchase',
              'PUR-01',
              'APPROVED',
              'Verification complete and ready for processing'
            ]
          ]
        }
      }
    ]
  }
];

export function normalizeWhatsappPhone(rawPhone) {
  const raw = String(rawPhone || '').trim();
  if (!raw) return '';
  let digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  // Default 10-digit Indian local mobile numbers to +91
  if (digits.length === 10) {
    digits = `91${digits}`;
  }
  return digits;
}

export function sanitizeTemplateParam(val, fallback = '-') {
  const clean = String(val ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, 1000);
  return clean || fallback;
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function sendText(res, status, text) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain');
  res.end(text);
}

async function readRawRequestBody(req) {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  if (typeof req.rawBody === 'string') return Buffer.from(req.rawBody, 'utf8');
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return Buffer.from(req.body, 'utf8');
  if (req.body && typeof req.body === 'object') {
    return Buffer.from(JSON.stringify(req.body), 'utf8');
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function fetchGraphJson(url, options = {}) {
  const fetchFn = getFetch();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), META_TIMEOUT_MS);
  try {
    const response = await fetchFn(url, { ...options, signal: controller.signal });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.error) {
      const baseMsg = data?.error?.message || `Meta Graph API error (${response.status})`;
      const detailMsg = data?.error?.error_user_msg || '';
      const msg = detailMsg && detailMsg !== baseMsg ? `${baseMsg} — ${detailMsg}` : baseMsg;
      const err = new Error(msg);
      err.statusCode = response.status >= 400 && response.status < 500 ? response.status : 502;
      err.metaCode = data?.error?.code;
      err.metaSubcode = data?.error?.error_subcode;
      err.metaPayload = data?.error || null;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function extForMimeType(mimeType = '') {
  const m = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (m === 'application/pdf') return 'pdf';
  if (m === 'image/jpeg' || m === 'image/jpg') return 'jpg';
  if (m === 'image/png') return 'png';
  if (m === 'image/webp') return 'webp';
  if (m === 'text/csv') return 'csv';
  if (m.includes('spreadsheetml') || m.includes('excel')) return 'xlsx';
  if (m.includes('wordprocessingml')) return 'docx';
  if (m.startsWith('audio/')) return m.split('/')[1] || 'ogg';
  if (m.startsWith('video/')) return m.split('/')[1] || 'mp4';
  return 'bin';
}

function safeWhatsappFilename(rawName, mimeType, mediaId) {
  const cleaned = String(rawName || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 100);
  if (cleaned && cleaned.includes('.')) return cleaned;
  const ext = extForMimeType(mimeType);
  const stem = cleaned || `whatsapp_doc_${String(mediaId || Date.now()).slice(-8)}`;
  return `${stem}.${ext}`;
}

async function downloadAndStoreWhatsappMedia({
  supabase,
  orgSlug = 'audit',
  mediaId,
  fallbackFilename = '',
  fallbackMimeType = '',
  caption = '',
  accessToken,
  graphVersion
}) {
  const defaultName = safeWhatsappFilename(fallbackFilename, fallbackMimeType, mediaId);
  if (!mediaId || !accessToken) {
    return {
      media_id: mediaId || '',
      file_name: defaultName,
      mime_type: fallbackMimeType || '',
      caption: caption || '',
      download_error: 'Access token unavailable to download WhatsApp media.'
    };
  }

  try {
    const metaInfo = await fetchGraphJson(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(mediaId)}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const downloadUrl = String(metaInfo?.url || '').trim();
    const mimeType = String(metaInfo?.mime_type || fallbackMimeType || 'application/octet-stream').trim();
    const finalName = safeWhatsappFilename(fallbackFilename, mimeType, mediaId);
    if (!downloadUrl || !/^https:\/\//i.test(downloadUrl)) {
      return {
        media_id: mediaId,
        file_name: finalName,
        mime_type: mimeType,
        caption: caption || '',
        download_error: 'Meta media lookup did not return a download URL.'
      };
    }

    const fetchFn = getFetch();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), META_TIMEOUT_MS);
    let binBuf;
    try {
      const resp = await fetchFn(downloadUrl, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: controller.signal
      });
      if (!resp.ok) {
        return {
          media_id: mediaId,
          file_name: finalName,
          mime_type: mimeType,
          caption: caption || '',
          download_error: `Media fetch failed (${resp.status}).`
        };
      }
      const arr = await resp.arrayBuffer();
      binBuf = Buffer.from(arr);
    } finally {
      clearTimeout(timer);
    }

    if (binBuf.length > MAX_INBOUND_MEDIA_BYTES) {
      return {
        media_id: mediaId,
        file_name: finalName,
        mime_type: mimeType,
        file_size: binBuf.length,
        caption: caption || '',
        download_error: 'Received file exceeds 25 MB upload limit.'
      };
    }

    const storagePath = `org_${orgSlug}/whatsapp_inbound/${Date.now()}_${finalName}`;
    if (supabase?.storage && typeof supabase.storage.from === 'function') {
      const { error: upErr } = await supabase.storage
        .from(AUDIT_STORAGE_BUCKET)
        .upload(storagePath, binBuf, { contentType: mimeType, upsert: true });
      if (upErr) {
        return {
          media_id: mediaId,
          file_name: finalName,
          mime_type: mimeType,
          file_size: binBuf.length,
          caption: caption || '',
          download_error: upErr.message || 'Storage upload failed.'
        };
      }
      return {
        media_id: mediaId,
        file_name: finalName,
        mime_type: mimeType,
        file_size: binBuf.length,
        storage_path: storagePath,
        caption: caption || ''
      };
    }

    return {
      media_id: mediaId,
      file_name: finalName,
      mime_type: mimeType,
      file_size: binBuf.length,
      caption: caption || '',
      download_error: 'Supabase storage unavailable.'
    };
  } catch (err) {
    return {
      media_id: mediaId,
      file_name: defaultName,
      mime_type: fallbackMimeType || '',
      caption: caption || '',
      download_error: err?.message || 'Could not download WhatsApp attachment.'
    };
  }
}

async function resolveOrgAndPlan(supabase, { orgId, orgSlug }) {
  let orgRow = null;
  if (orgId && UUID_RE.test(String(orgId))) {
    const { data } = await supabase
      .from('crr_organizations')
      .select('id, organization_name, settings')
      .eq('id', orgId)
      .limit(1)
      .maybeSingle();
    orgRow = data || null;
  } else if (orgSlug) {
    const { data } = await supabase
      .from('crr_organizations')
      .select('id, organization_name, settings')
      .eq('settings->>org_slug', String(orgSlug).trim())
      .limit(1)
      .maybeSingle();
    orgRow = data || null;
  }

  if (!orgRow) {
    const err = new Error('Organization not found.');
    err.statusCode = 404;
    throw err;
  }

  const { data: profiles } = await supabase
    .from('audit_profiles')
    .select('plan_tier, updated_at')
    .eq('organisation_id', orgRow.id)
    .order('updated_at', { ascending: false })
    .limit(1);

  const planTier = String(profiles?.[0]?.plan_tier || 'growth').toLowerCase();
  return { orgRow, planTier };
}

export async function fetchLiveWabaTemplates(wabaId, accessToken, graphVersion) {
  if (!wabaId || !accessToken) return [];
  const listRes = await fetchGraphJson(
    `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(wabaId)}/message_templates?fields=id,name,status,category,language,rejected_reason,components&limit=100`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  return Array.isArray(listRes?.data) ? listRes.data : [];
}

export async function provisionWhatsAppTemplates(wabaId, accessToken, graphVersion) {
  if (!wabaId || !accessToken) return [];
  const results = [];
  let existing = [];
  try {
    existing = await fetchLiveWabaTemplates(wabaId, accessToken, graphVersion);
  } catch (err) {
    return [{ name: 'sync_error', status: 'ERROR', error: err?.message || 'Could not list templates' }];
  }

  for (const tpl of P3_WHATSAPP_TEMPLATES) {
    const hit =
      existing.find(
        (t) =>
          String(t.name || '').toLowerCase() === tpl.name.toLowerCase() &&
          String(t.language || '').toLowerCase() === tpl.language.toLowerCase()
      ) || existing.find((t) => String(t.name || '').toLowerCase() === tpl.name.toLowerCase());

    if (hit) {
      const hitStatus = String(hit.status || 'PENDING').toUpperCase();
      const rejectReason =
        hit.rejected_reason && String(hit.rejected_reason).toUpperCase() !== 'NONE'
          ? String(hit.rejected_reason)
          : undefined;

      // Auto-edit & resubmit REJECTED templates using current wording (never touch APPROVED templates)
      if (hitStatus === 'REJECTED' && hit.id) {
        try {
          await fetchGraphJson(
            `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(hit.id)}`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`
              },
              body: JSON.stringify({
                category: tpl.category,
                components: tpl.components
              })
            }
          );
          results.push({
            id: hit.id,
            name: hit.name || tpl.name,
            status: 'PENDING',
            category: tpl.category,
            language: hit.language || tpl.language
          });
          continue;
        } catch (resubmitErr) {
          results.push({
            id: hit.id,
            name: hit.name || tpl.name,
            status: 'REJECTED',
            category: hit.category || tpl.category,
            language: hit.language || tpl.language,
            reason: rejectReason,
            error: resubmitErr?.message || rejectReason || 'Rejected by Meta; edit in WhatsApp Manager and resubmit.'
          });
          continue;
        }
      }

      results.push({
        id: hit.id || '',
        name: hit.name || tpl.name,
        status: hitStatus,
        category: hit.category || tpl.category,
        language: hit.language || tpl.language,
        ...(rejectReason ? { reason: rejectReason } : {})
      });
      continue;
    }

    try {
      const created = await fetchGraphJson(
        `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(wabaId)}/message_templates`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${accessToken}`
          },
          body: JSON.stringify(tpl)
        }
      );
      results.push({
        id: created?.id || '',
        name: tpl.name,
        status: String(created?.status || 'PENDING').toUpperCase(),
        category: tpl.category,
        language: tpl.language
      });
    } catch (err) {
      results.push({
        id: '',
        name: tpl.name,
        status: 'ERROR',
        category: tpl.category,
        language: tpl.language,
        error: err?.message || 'Failed to provision template'
      });
    }
  }

  return results;
}

export async function fetchWabaPaymentStatus(wabaId, businessId, accessToken, graphVersion) {
  const billingHubUrl = businessId
    ? `https://business.facebook.com/latest/billing_hub/accounts?business_id=${encodeURIComponent(businessId)}&asset_id=${encodeURIComponent(wabaId || '')}`
    : 'https://business.facebook.com/latest/billing_hub/accounts';

  if (!wabaId || !accessToken) {
    return {
      account_review_status: 'unknown',
      has_billing_activity: false,
      last_billing_event: null,
      billing_hub_url: billingHubUrl
    };
  }

  let reviewStatus = 'unknown';
  let lastBillingEvent = null;
  let hasBillingActivity = false;

  try {
    const wabaInfo = await fetchGraphJson(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(wabaId)}?fields=id,name,account_review_status,currency`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    reviewStatus = String(wabaInfo?.account_review_status || 'unknown');
  } catch {
    // Best-effort check
  }

  try {
    const actRes = await fetchGraphJson(
      `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(wabaId)}/activities?limit=25`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const events = Array.isArray(actRes?.data) ? actRes.data : [];
    const billingEvents = events.filter((e) =>
      ['BILLING_ADDED', 'BILLING_UPDATED', 'BILLING_DELETED'].includes(String(e?.event_name || '').toUpperCase())
    );
    if (billingEvents.length > 0) {
      lastBillingEvent = billingEvents[0];
      hasBillingActivity = String(lastBillingEvent.event_name || '').toUpperCase() !== 'BILLING_DELETED';
    }
  } catch {
    // Optional endpoint permission
  }

  return {
    account_review_status: reviewStatus,
    has_billing_activity: hasBillingActivity,
    last_billing_event: lastBillingEvent,
    billing_hub_url: billingHubUrl
  };
}

export async function resolveOrgWhatsappSender(supabase, orgId, planTier = 'growth') {
  const env = getWhatsappEnv();

  if (supabase && orgId && isWhatsappPlanAllowed(planTier)) {
    try {
      const { data: rows } = await supabase
        .from('audit_whatsapp_integrations')
        .select('id, provider, status, waba_id, phone_number_id, phone_number, verified_name, business_id, encrypted_access_token, metadata')
        .eq('organisation_id', orgId)
        .eq('status', 'active')
        .order('updated_at', { ascending: false })
        .limit(1);

      const active = rows?.[0];
      if (active?.phone_number_id && active?.encrypted_access_token && env.encryptionKey) {
        const decrypted = decryptToken(active.encrypted_access_token, env.encryptionKey);
        if (decrypted) {
          return {
            phone_number_id: String(active.phone_number_id).trim(),
            display_phone: String(active.phone_number || '').trim(),
            verified_name: String(active.verified_name || '').trim(),
            waba_id: String(active.waba_id || '').trim(),
            access_token: decrypted,
            is_fallback: false,
            integration_id: active.id,
            provider: active.provider || 'meta_embedded',
            templates: Array.isArray(active.metadata?.templates) ? active.metadata.templates : []
          };
        }
      }
    } catch {
      // Optional table before migration runs
    }
  }

  return null;
}

export async function computeWhatsappWindow(supabase, orgId, recipientPhone) {
  const normalized = normalizeWhatsappPhone(recipientPhone);
  if (!supabase || !orgId || !normalized) {
    return { open: false, lastInboundAt: null, expiresAt: null };
  }

  try {
    const { data: rows } = await supabase
      .from('audit_whatsapp_messages')
      .select('created_at, metadata')
      .eq('organisation_id', orgId)
      .eq('recipient_phone', normalized)
      .eq('direction', 'inbound')
      .order('created_at', { ascending: false })
      .limit(1);

    const last = rows?.[0];
    if (!last?.created_at) {
      return { open: false, lastInboundAt: null, expiresAt: null };
    }
    const lastMs = Date.parse(last.created_at);
    if (!Number.isFinite(lastMs)) {
      return { open: false, lastInboundAt: null, expiresAt: null };
    }
    const expiresMs = lastMs + TWENTY_FOUR_HOURS_MS;
    return {
      open: Date.now() < expiresMs,
      lastInboundAt: last.created_at,
      expiresAt: new Date(expiresMs).toISOString()
    };
  } catch {
    return { open: false, lastInboundAt: null, expiresAt: null };
  }
}

async function logWhatsappMessage(supabase, row) {
  if (!supabase) return null;
  try {
    const { data } = await supabase
      .from('audit_whatsapp_messages')
      .insert(row)
      .select('id, provider_message_id, delivery_state, fallback_used, created_at')
      .single();
    return data || null;
  } catch {
    return null;
  }
}

export async function sendAuditWhatsappMessage({
  supabase = getDb(),
  orgId,
  planTier = 'growth',
  auditRunId = null,
  partyName = '',
  toPhone,
  textBody = '',
  templateName = '',
  templateLanguage = 'en',
  templateParams = []
}) {
  const env = getWhatsappEnv();
  const normalizedPhone = normalizeWhatsappPhone(toPhone);
  if (!normalizedPhone) {
    return { sent: false, skipped: true, error: 'Valid recipient WhatsApp number is required.' };
  }

  const sender = await resolveOrgWhatsappSender(supabase, orgId, planTier);
  if (!sender) {
    return {
      sent: false,
      skipped: true,
      error: 'No WhatsApp Business account connected for this organization.'
    };
  }

  const windowInfo = await computeWhatsappWindow(supabase, orgId, normalizedPhone);
  const matchingTpl = templateName
    ? (sender.templates || []).find((t) => String(t.name || '').toLowerCase() === templateName.toLowerCase())
    : null;
  const templateExplicitlyBlocked =
    matchingTpl && ['REJECTED', 'DISABLED', 'PAUSED', 'ERROR'].includes(String(matchingTpl.status || '').toUpperCase());
  const templatePendingOnTenant =
    !sender.is_fallback && matchingTpl && String(matchingTpl.status || '').toUpperCase() === 'PENDING';

  // Decide whether to send a template or free-form text
  let useTemplate = Boolean(templateName) && !templateExplicitlyBlocked;
  if (templatePendingOnTenant && windowInfo.open && textBody) {
    // Customer messaged within 24h, so send immediate text while template awaits Meta review
    useTemplate = false;
  }

  if (templateExplicitlyBlocked && !windowInfo.open) {
    const blockedStatus = String(matchingTpl?.status || 'REJECTED').toUpperCase();
    const errMsg = `Meta template "${templateName}" is ${blockedStatus}${matchingTpl?.reason ? ` (${matchingTpl.reason})` : ''}. Click Sync / Provision to resubmit or edit it in Meta WhatsApp Manager.`;
    return {
      sent: false,
      statusCode: 400,
      code: 'template_blocked',
      error: errMsg,
      fallback_used: sender.is_fallback,
      sender_phone: sender.display_phone || sender.phone_number_id
    };
  }

  if (!useTemplate && !windowInfo.open) {
    const errMsg = templatePendingOnTenant
      ? `Template "${templateName}" is still PENDING Meta approval and the 24-hour customer service window is closed.`
      : 'WhatsApp 24-hour customer service window is closed; an approved Meta template is required.';

    await logWhatsappMessage(supabase, {
      organisation_id: orgId,
      audit_run_id: auditRunId || null,
      party_name: String(partyName || ''),
      recipient_phone: normalizedPhone,
      direction: 'outbound',
      message_type: 'text',
      template_name: templateName || '',
      message_body: String(textBody || '').slice(0, 2000),
      delivery_state: 'failed',
      error_detail: errMsg,
      provider_message_id: '',
      phone_number_id: sender.phone_number_id,
      fallback_used: sender.is_fallback,
      metadata: { reason: 'whatsapp_window_closed' }
    });

    return {
      sent: false,
      statusCode: 409,
      code: 'whatsapp_window_closed',
      error: errMsg,
      fallback_used: sender.is_fallback,
      sender_phone: sender.display_phone || sender.phone_number_id
    };
  }

  const graphUrl = `https://graph.facebook.com/${env.graphVersion}/${encodeURIComponent(sender.phone_number_id)}/messages`;
  const payload = useTemplate
    ? {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: normalizedPhone,
        type: 'template',
        template: {
          name: templateName,
          language: { code: matchingTpl?.language || templateLanguage || 'en' },
          ...(Array.isArray(templateParams) && templateParams.length > 0
            ? {
                components: [
                  {
                    type: 'body',
                    parameters: templateParams.map((p) => ({
                      type: 'text',
                      text: sanitizeTemplateParam(p)
                    }))
                  }
                ]
              }
            : {})
        }
      }
    : {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: normalizedPhone,
        type: 'text',
        text: { preview_url: false, body: String(textBody || '').slice(0, 4096) }
      };

  try {
    const graphRes = await fetchGraphJson(graphUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${sender.access_token}`
      },
      body: JSON.stringify(payload)
    });

    const wamid = String(graphRes?.messages?.[0]?.id || '').trim();
    const messageStatus = String(graphRes?.messages?.[0]?.message_status || 'sent').toLowerCase();
    const deliveryState = messageStatus === 'accepted' ? 'accepted' : 'sent';

    await logWhatsappMessage(supabase, {
      organisation_id: orgId,
      audit_run_id: auditRunId || null,
      party_name: String(partyName || ''),
      recipient_phone: normalizedPhone,
      direction: 'outbound',
      message_type: useTemplate ? 'template' : 'text',
      template_name: useTemplate ? templateName : '',
      message_body: String(textBody || templateParams.join(' · ')).slice(0, 2000),
      delivery_state: deliveryState,
      error_detail: '',
      provider_message_id: wamid,
      phone_number_id: sender.phone_number_id,
      fallback_used: sender.is_fallback,
      metadata: {
        provider: sender.provider,
        verified_name: sender.verified_name,
        waba_id: sender.waba_id
      }
    });

    return {
      sent: true,
      wamid,
      delivery_state: deliveryState,
      message_type: useTemplate ? 'template' : 'text',
      template_name: useTemplate ? templateName : '',
      fallback_used: sender.is_fallback,
      sender_phone: sender.display_phone || sender.phone_number_id,
      phone_number_id: sender.phone_number_id
    };
  } catch (err) {
    // If template failed because it isn't approved yet AND window is open, retry once as text
    if (useTemplate && windowInfo.open && textBody) {
      return sendAuditWhatsappMessage({
        supabase,
        orgId,
        planTier,
        auditRunId,
        partyName,
        toPhone: normalizedPhone,
        textBody,
        templateName: ''
      });
    }

    const errMsg = err?.message || 'Failed to dispatch WhatsApp message.';
    await logWhatsappMessage(supabase, {
      organisation_id: orgId,
      audit_run_id: auditRunId || null,
      party_name: String(partyName || ''),
      recipient_phone: normalizedPhone,
      direction: 'outbound',
      message_type: useTemplate ? 'template' : 'text',
      template_name: useTemplate ? templateName : '',
      message_body: String(textBody || '').slice(0, 2000),
      delivery_state: 'failed',
      error_detail: errMsg,
      provider_message_id: '',
      phone_number_id: sender.phone_number_id,
      fallback_used: sender.is_fallback,
      metadata: { metaCode: err?.metaCode || null, metaSubcode: err?.metaSubcode || null }
    });

    return {
      sent: false,
      error: errMsg,
      metaCode: err?.metaCode,
      fallback_used: sender.is_fallback,
      sender_phone: sender.display_phone || sender.phone_number_id
    };
  }
}

export function verifyMetaWebhookSignature(rawBuffer, signatureHeader, appSecret) {
  if (!appSecret) return true;
  const sig = String(signatureHeader || '').trim();
  if (!sig.startsWith('sha256=')) return false;
  const providedHex = sig.slice('sha256='.length);
  const expectedHex = crypto.createHmac('sha256', appSecret).update(rawBuffer).digest('hex');
  try {
    const a = Buffer.from(providedHex, 'hex');
    const b = Buffer.from(expectedHex, 'hex');
    return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function sanitizeIntegrationRow(row) {
  if (!row) return null;
  const { encrypted_access_token: _secret, ...safe } = row;
  return safe;
}

export async function handleAuditWhatsappRequest(req, res, path, preParsedUrl = null) {
  const env = getWhatsappEnv();
  const supabase = getDb();
  const url = preParsedUrl || new URL(req.url || path, 'http://localhost');
  const method = String(req.method || 'GET').toUpperCase();

  try {
    // 1. GET /api/audit/whatsapp/config
    if (path === '/api/audit/whatsapp/config' && method === 'GET') {
      return sendJson(res, 200, {
        success: true,
        app_id: env.appId,
        config_id: env.configId,
        graph_version: env.graphVersion,
        is_configured: Boolean(env.appId && env.configId && env.appSecret)
      });
    }

    // 2. GET /api/webhooks/whatsapp (Meta verification handshake)
    if (path === '/api/webhooks/whatsapp' && method === 'GET') {
      const mode = url.searchParams.get('hub.mode') || '';
      const token = url.searchParams.get('hub.verify_token') || '';
      const challenge = url.searchParams.get('hub.challenge') || '';

      if (!env.verifyToken) {
        return sendText(res, 500, 'WHATSAPP_VERIFY_TOKEN is not configured.');
      }

      const a = Buffer.from(token, 'utf8');
      const b = Buffer.from(env.verifyToken, 'utf8');
      const matches = a.length === b.length && crypto.timingSafeEqual(a, b);
      if (mode === 'subscribe' && matches) {
        return sendText(res, 200, challenge);
      }
      return sendText(res, 403, 'Verification failed.');
    }

    // 3. POST /api/webhooks/whatsapp (Inbound messages, delivery statuses & template updates)
    if (path === '/api/webhooks/whatsapp' && method === 'POST') {
      const rawBuf = await readRawRequestBody(req);
      const sigHeader = req.headers?.['x-hub-signature-256'];
      if (env.appSecret && !verifyMetaWebhookSignature(rawBuf, sigHeader, env.appSecret)) {
        return sendJson(res, 401, { success: false, error: 'Invalid webhook signature.' });
      }

      let body = {};
      try {
        body = JSON.parse(rawBuf.toString('utf8') || '{}');
      } catch {
        return sendJson(res, 200, { received: true });
      }

      const entries = Array.isArray(body?.entry) ? body.entry : [];
      for (const entry of entries) {
        const wabaId = String(entry?.id || '').trim();
        const changes = Array.isArray(entry?.changes) ? entry.changes : [];
        for (const chg of changes) {
          const field = String(chg?.field || '');
          const val = chg?.value || {};

          if (field === 'message_template_status_update' && wabaId) {
            const tplName = String(val?.message_template_name || '').trim();
            const tplEvent = String(val?.event || '').toUpperCase();
            if (tplName && tplEvent) {
              try {
                const { data: rows } = await supabase
                  .from('audit_whatsapp_integrations')
                  .select('id, metadata')
                  .eq('waba_id', wabaId);
                for (const row of rows || []) {
                  const list = Array.isArray(row.metadata?.templates) ? [...row.metadata.templates] : [];
                  const idx = list.findIndex((t) => String(t.name || '').toLowerCase() === tplName.toLowerCase());
                  const updatedEntry = {
                    ...(idx >= 0 ? list[idx] : { name: tplName }),
                    status: tplEvent,
                    reason: val?.reason || undefined,
                    updated_at: new Date().toISOString()
                  };
                  if (idx >= 0) list[idx] = updatedEntry;
                  else list.push(updatedEntry);
                  await supabase
                    .from('audit_whatsapp_integrations')
                    .update({
                      metadata: { ...(row.metadata || {}), templates: list, templates_synced_at: new Date().toISOString() },
                      updated_at: new Date().toISOString()
                    })
                    .eq('id', row.id);
                }
              } catch {
                // Keep 200 OK for Meta webhook
              }
            }
          }

          if (Array.isArray(val?.statuses)) {
            for (const st of val.statuses) {
              const wamid = String(st?.id || '').trim();
              const deliveryState = String(st?.status || '').toLowerCase();
              const recipientPhone = normalizeWhatsappPhone(st?.recipient_id || '');
              const errorText = Array.isArray(st?.errors) && st.errors[0]
                ? `${st.errors[0].title || ''} ${st.errors[0].message || ''}`.trim()
                : '';

              if (!deliveryState) continue;
              const patch = {
                delivery_state: ['sent', 'delivered', 'read', 'failed'].includes(deliveryState) ? deliveryState : 'sent',
                ...(errorText ? { error_detail: errorText } : {}),
                updated_at: new Date().toISOString()
              };

              try {
                let updated = false;
                if (wamid) {
                  const { data: matched } = await supabase
                    .from('audit_whatsapp_messages')
                    .update(patch)
                    .eq('provider_message_id', wamid)
                    .select('id');
                  updated = Array.isArray(matched) && matched.length > 0;
                }
                if (!updated && recipientPhone) {
                  const phoneNumberId = String(val?.metadata?.phone_number_id || '').trim();
                  let q = supabase
                    .from('audit_whatsapp_messages')
                    .select('id')
                    .eq('recipient_phone', recipientPhone)
                    .eq('direction', 'outbound')
                    .order('created_at', { ascending: false })
                    .limit(1);
                  if (phoneNumberId) q = q.eq('phone_number_id', phoneNumberId);
                  const { data: fallbackRows } = await q;
                  if (fallbackRows?.[0]?.id) {
                    await supabase.from('audit_whatsapp_messages').update(patch).eq('id', fallbackRows[0].id);
                  }
                }
              } catch {
                // Keep 200 OK
              }
            }
          }

          if (Array.isArray(val?.messages)) {
            const phoneNumberId = String(val?.metadata?.phone_number_id || '').trim();
            let orgIdForInbound = null;
            let integrationTokenForInbound = '';
            if (phoneNumberId) {
              const { data: intRows } = await supabase
                .from('audit_whatsapp_integrations')
                .select('organisation_id, encrypted_access_token')
                .eq('phone_number_id', phoneNumberId)
                .eq('status', 'active')
                .limit(1);
              orgIdForInbound = intRows?.[0]?.organisation_id || null;
              if (intRows?.[0]?.encrypted_access_token && env.encryptionKey) {
                try {
                  integrationTokenForInbound = decryptToken(intRows[0].encrypted_access_token, env.encryptionKey);
                } catch {
                  integrationTokenForInbound = '';
                }
              }
            }

            for (const msg of val.messages) {
              const fromPhone = normalizeWhatsappPhone(msg?.from || '');
              const wamid = String(msg?.id || '').trim();
              const msgType = String(msg?.type || 'text').toLowerCase();
              const replyTo = String(msg?.context?.id || '').trim();
              const mediaObj = ['document', 'image', 'audio', 'video'].includes(msgType)
                ? msg?.[msgType] || null
                : null;
              const caption = String(mediaObj?.caption || '').trim();
              const fallbackMediaLabel = mediaObj?.filename
                ? `📎 ${mediaObj.filename}`
                : mediaObj
                  ? `📎 WhatsApp ${msgType}`
                  : `[${msgType}]`;
              const textContent =
                msg?.text?.body ||
                msg?.button?.text ||
                msg?.interactive?.button_reply?.title ||
                msg?.interactive?.list_reply?.title ||
                caption ||
                fallbackMediaLabel;
              const isOptOut = OPT_OUT_KEYWORDS.has(String(textContent || '').trim().toLowerCase());

              if (!fromPhone) continue;

              let targetOrgId = orgIdForInbound;
              if (!targetOrgId) {
                const { data: priorOut } = await supabase
                  .from('audit_whatsapp_messages')
                  .select('organisation_id')
                  .eq('recipient_phone', fromPhone)
                  .order('created_at', { ascending: false })
                  .limit(1);
                targetOrgId = priorOut?.[0]?.organisation_id || null;
              }

              if (targetOrgId) {
                // Resolve org_slug + active token if phone_number_id lookup didn't supply it
                let orgSlugForInbound = 'audit';
                try {
                  const { data: orgInfo } = await supabase
                    .from('crr_organizations')
                    .select('settings')
                    .eq('id', targetOrgId)
                    .limit(1)
                    .maybeSingle();
                  if (orgInfo?.settings?.org_slug) {
                    orgSlugForInbound = String(orgInfo.settings.org_slug).trim() || 'audit';
                  }
                } catch {
                  orgSlugForInbound = 'audit';
                }

                let mediaToken = integrationTokenForInbound;
                if (!mediaToken && env.encryptionKey) {
                  try {
                    const { data: activeInts } = await supabase
                      .from('audit_whatsapp_integrations')
                      .select('encrypted_access_token')
                      .eq('organisation_id', targetOrgId)
                      .eq('status', 'active')
                      .limit(1);
                    if (activeInts?.[0]?.encrypted_access_token) {
                      mediaToken = decryptToken(activeInts[0].encrypted_access_token, env.encryptionKey);
                    }
                  } catch {
                    mediaToken = '';
                  }
                }

                // Correlate inbound message/document to the exact replied or latest audit run
                let linkedAuditRunId = null;
                let resolvedPartyName = String(val?.contacts?.[0]?.profile?.name || '').trim();
                try {
                  if (replyTo) {
                    const { data: refMsgs } = await supabase
                      .from('audit_whatsapp_messages')
                      .select('audit_run_id, party_name')
                      .eq('organisation_id', targetOrgId)
                      .eq('provider_message_id', replyTo)
                      .limit(1);
                    if (refMsgs?.[0]?.audit_run_id) linkedAuditRunId = refMsgs[0].audit_run_id;
                    if (!resolvedPartyName && refMsgs?.[0]?.party_name) resolvedPartyName = refMsgs[0].party_name;
                  }
                  if (!linkedAuditRunId) {
                    const { data: recentPhoneMsgs } = await supabase
                      .from('audit_whatsapp_messages')
                      .select('audit_run_id, party_name, direction')
                      .eq('organisation_id', targetOrgId)
                      .eq('recipient_phone', fromPhone)
                      .order('created_at', { ascending: false })
                      .limit(10);
                    const matchRun = (recentPhoneMsgs || []).find((m) => m.audit_run_id);
                    if (matchRun?.audit_run_id) linkedAuditRunId = matchRun.audit_run_id;
                    if (!resolvedPartyName) {
                      const matchParty = (recentPhoneMsgs || []).find((m) => m.party_name);
                      if (matchParty?.party_name) resolvedPartyName = matchParty.party_name;
                    }
                  }
                } catch {
                  // Non-fatal linking lookup
                }

                const attachments = [];
                if (mediaObj?.id) {
                  const att = await downloadAndStoreWhatsappMedia({
                    supabase,
                    orgSlug: orgSlugForInbound,
                    mediaId: String(mediaObj.id),
                    fallbackFilename: String(mediaObj.filename || ''),
                    fallbackMimeType: String(mediaObj.mime_type || ''),
                    caption,
                    accessToken: mediaToken,
                    graphVersion: env.graphVersion
                  });
                  attachments.push(att);
                }

                await logWhatsappMessage(supabase, {
                  organisation_id: targetOrgId,
                  audit_run_id: linkedAuditRunId || null,
                  party_name: resolvedPartyName,
                  recipient_phone: fromPhone,
                  direction: 'inbound',
                  message_type: msgType,
                  template_name: '',
                  message_body: String(textContent).slice(0, 2000),
                  delivery_state: 'received',
                  error_detail: '',
                  provider_message_id: wamid,
                  reply_to_wamid: replyTo,
                  phone_number_id: phoneNumberId,
                  fallback_used: false,
                  metadata: {
                    opt_out: isOptOut,
                    ...(caption ? { caption } : {}),
                    ...(attachments.length > 0 ? { attachments } : {})
                  }
                });
              }
            }
          }
        }
      }

      return sendJson(res, 200, { received: true });
    }

    // Read body for remaining JSON routes
    const rawBuf = method === 'GET' ? Buffer.alloc(0) : await readRawRequestBody(req);
    let body = {};
    try {
      body = rawBuf.length ? JSON.parse(rawBuf.toString('utf8')) : {};
    } catch {
      return sendJson(res, 400, { success: false, error: 'Invalid JSON request body.' });
    }

    const orgId = String(url.searchParams.get('orgId') || body.orgId || '').trim();
    const orgSlug = String(url.searchParams.get('orgSlug') || body.orgSlug || '').trim();
    const { orgRow, planTier } = await resolveOrgAndPlan(supabase, { orgId, orgSlug });
    const planAllowed = isWhatsappPlanAllowed(planTier);

    // 4. GET or POST /api/audit/whatsapp/status
    if (path === '/api/audit/whatsapp/status' && (method === 'GET' || method === 'POST')) {
      const [{ data: intRows }, { data: msgRows }] = await Promise.all([
        supabase
          .from('audit_whatsapp_integrations')
          .select('id, organisation_id, provider, status, waba_id, phone_number_id, phone_number, verified_name, business_id, metadata, connected_by, created_at, updated_at')
          .eq('organisation_id', orgRow.id)
          .order('updated_at', { ascending: false }),
        supabase
          .from('audit_whatsapp_messages')
          .select('id, audit_run_id, party_name, recipient_phone, direction, message_type, template_name, message_body, delivery_state, error_detail, provider_message_id, fallback_used, metadata, created_at')
          .eq('organisation_id', orgRow.id)
          .order('created_at', { ascending: false })
          .limit(20)
      ]);

      let active = (intRows || []).find((r) => r.status === 'active') || null;
      // Live-refresh Meta template statuses on status load so P3 never shows stale APPROVED/PENDING
      if (active?.waba_id && env.encryptionKey) {
        try {
          const { data: tokRow } = await supabase
            .from('audit_whatsapp_integrations')
            .select('encrypted_access_token')
            .eq('id', active.id)
            .single();
          if (tokRow?.encrypted_access_token) {
            const token = decryptToken(tokRow.encrypted_access_token, env.encryptionKey);
            const liveRaw = await fetchLiveWabaTemplates(active.waba_id, token, env.graphVersion);
            const canonicalNames = new Set(P3_WHATSAPP_TEMPLATES.map((t) => t.name.toLowerCase()));
            const liveList = liveRaw
              .filter((t) => canonicalNames.has(String(t.name || '').toLowerCase()))
              .map((t) => ({
                id: t.id || '',
                name: t.name || '',
                status: String(t.status || 'PENDING').toUpperCase(),
                category: t.category || 'UTILITY',
                language: t.language || 'en',
                ...(t.rejected_reason && String(t.rejected_reason).toUpperCase() !== 'NONE'
                  ? { reason: String(t.rejected_reason) }
                  : {})
              }));
            const nextMeta = {
              ...(active.metadata || {}),
              templates: liveList,
              templates_synced_at: new Date().toISOString()
            };
            active = { ...active, metadata: nextMeta };
            await supabase
              .from('audit_whatsapp_integrations')
              .update({ metadata: nextMeta, updated_at: new Date().toISOString() })
              .eq('id', active.id);
          }
        } catch {
          // Keep cached metadata if Meta API is temporarily unreachable
        }
      }

      return sendJson(res, 200, {
        success: true,
        plan_tier: planTier,
        plan_allowed: planAllowed,
        connected: Boolean(active),
        integration: sanitizeIntegrationRow(active),
        recent_messages: msgRows || []
      });
    }

    if (!planAllowed) {
      return sendJson(res, 403, {
        success: false,
        error: 'WhatsApp Business integration is available on Growth and Enterprise plans.'
      });
    }

    // 5. POST /api/audit/whatsapp/embedded-signup
    if (path === '/api/audit/whatsapp/embedded-signup' && method === 'POST') {
      const code = String(body.code || '').trim();
      let wabaId = String(body.waba_id || '').trim();
      let phoneNumberId = String(body.phone_number_id || '').trim();
      const businessId = String(body.business_id || '').trim();
      const pin = String(body.pin || '000000').replace(/\D/g, '').slice(0, 6) || '000000';

      if (!code) {
        return sendJson(res, 400, { success: false, error: 'OAuth authorization code is required.' });
      }
      if (!env.appSecret) {
        return sendJson(res, 500, { success: false, error: 'WHATSAPP_META_APP_SECRET is not configured on the server.' });
      }
      if (!env.encryptionKey) {
        return sendJson(res, 500, { success: false, error: 'META_TOKEN_ENCRYPTION_KEY is not configured on the server.' });
      }

      // 1) Exchange code for access token
      const tokenRes = await fetchGraphJson(
        `https://graph.facebook.com/${env.graphVersion}/oauth/access_token`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            client_id: env.appId,
            client_secret: env.appSecret,
            code
          })
        }
      );
      const accessToken = String(tokenRes?.access_token || '').trim();
      if (!accessToken) {
        return sendJson(res, 502, { success: false, error: 'Meta did not return an access token.' });
      }

      // Resolve phone_number_id via WABA if Meta postMessage omitted it
      if (!phoneNumberId && wabaId) {
        try {
          const pnRes = await fetchGraphJson(
            `https://graph.facebook.com/${env.graphVersion}/${encodeURIComponent(wabaId)}/phone_numbers?fields=id,display_phone_number,verified_name`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          if (Array.isArray(pnRes?.data) && pnRes.data[0]?.id) {
            phoneNumberId = String(pnRes.data[0].id).trim();
          }
        } catch {
          // Best-effort lookup
        }
      }

      if (!phoneNumberId) {
        return sendJson(res, 400, {
          success: false,
          error: 'Meta Embedded Signup did not return a WhatsApp phone_number_id. Please complete phone number selection.'
        });
      }

      // 2) Query phone details
      let displayPhone = '';
      let verifiedName = '';
      try {
        const phoneRes = await fetchGraphJson(
          `https://graph.facebook.com/${env.graphVersion}/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        displayPhone = String(phoneRes?.display_phone_number || '').trim();
        verifiedName = String(phoneRes?.verified_name || '').trim();
      } catch {
        // Non-fatal metadata fetch
      }

      // 3) Subscribe WABA to app webhooks
      let webhookSubscribed = false;
      if (wabaId) {
        try {
          await fetchGraphJson(
            `https://graph.facebook.com/${env.graphVersion}/${encodeURIComponent(wabaId)}/subscribed_apps`,
            {
              method: 'POST',
              headers: { Authorization: `Bearer ${accessToken}` }
            }
          );
          webhookSubscribed = true;
        } catch {
          webhookSubscribed = false;
        }
      }

      // 4) Register phone number (best-effort; already-registered or coexistence numbers may return harmless warning)
      let phoneRegistered = false;
      try {
        await fetchGraphJson(
          `https://graph.facebook.com/${env.graphVersion}/${encodeURIComponent(phoneNumberId)}/register`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`
            },
            body: JSON.stringify({ messaging_product: 'whatsapp', pin })
          }
        );
        phoneRegistered = true;
      } catch {
        phoneRegistered = false;
      }

      // 5) Provision standard P3 templates & check payment status
      const [templates, payment] = await Promise.all([
        provisionWhatsAppTemplates(wabaId, accessToken, env.graphVersion),
        fetchWabaPaymentStatus(wabaId, businessId, accessToken, env.graphVersion)
      ]);

      const encryptedAccessToken = encryptToken(accessToken, env.encryptionKey);
      const nowIso = new Date().toISOString();
      const metadata = {
        verified_name: verifiedName,
        business_id: businessId,
        connected_at_timestamp: nowIso,
        webhook_subscribed: webhookSubscribed,
        phone_registered: phoneRegistered,
        templates,
        templates_synced_at: nowIso,
        payment
      };

      const { data: savedRow, error: saveErr } = await supabase
        .from('audit_whatsapp_integrations')
        .upsert(
          {
            organisation_id: orgRow.id,
            provider: 'meta_embedded',
            status: 'active',
            waba_id: wabaId,
            phone_number_id: phoneNumberId,
            phone_number: displayPhone,
            verified_name: verifiedName,
            business_id: businessId,
            encrypted_access_token: encryptedAccessToken,
            metadata,
            connected_by: String(body.actor?.name || body.actor?.id || 'p3_user'),
            updated_at: nowIso
          },
          { onConflict: 'organisation_id,provider' }
        )
        .select('id, organisation_id, provider, status, waba_id, phone_number_id, phone_number, verified_name, business_id, metadata, connected_by, created_at, updated_at')
        .single();

      if (saveErr) {
        return sendJson(res, 500, { success: false, error: `Failed to save WhatsApp integration: ${saveErr.message}` });
      }

      // Mirror non-secret display metadata into crr_organizations.settings.channels.whatsapp
      const nextSettings = {
        ...(orgRow.settings || {}),
        channels: {
          ...((orgRow.settings && orgRow.settings.channels) || {}),
          whatsapp: {
            account_id: savedRow.id,
            account_name: verifiedName || displayPhone,
            phone_number_id: phoneNumberId,
            display_phone: displayPhone,
            waba_id: wabaId,
            provider: 'meta_embedded'
          }
        }
      };
      await supabase.from('crr_organizations').update({ settings: nextSettings }).eq('id', orgRow.id);

      return sendJson(res, 200, {
        success: true,
        integration: sanitizeIntegrationRow(savedRow)
      });
    }

    // 6. DELETE /api/audit/whatsapp (Disconnect tenant WABA)
    if (path === '/api/audit/whatsapp' && method === 'DELETE') {
      await supabase
        .from('audit_whatsapp_integrations')
        .delete()
        .eq('organisation_id', orgRow.id);

      if (orgRow.settings?.channels?.whatsapp) {
        const nextChannels = { ...(orgRow.settings.channels || {}) };
        delete nextChannels.whatsapp;
        await supabase
          .from('crr_organizations')
          .update({ settings: { ...(orgRow.settings || {}), channels: nextChannels } })
          .eq('id', orgRow.id);
      }

      return sendJson(res, 200, {
        success: true,
        disconnected: true
      });
    }

    // 7. GET / POST /api/audit/whatsapp/templates
    if (path === '/api/audit/whatsapp/templates' && (method === 'GET' || method === 'POST')) {
      const sender = await resolveOrgWhatsappSender(supabase, orgRow.id, planTier);
      if (!sender || sender.is_fallback || !sender.waba_id) {
        return sendJson(res, 400, {
          success: false,
          error: 'Connect a WhatsApp Business Account first to manage or sync Meta templates.'
        });
      }

      let templates = [];
      if (method === 'POST' && body.action === 'create' && body.template) {
        const customTpl = body.template;
        await fetchGraphJson(
          `https://graph.facebook.com/${env.graphVersion}/${encodeURIComponent(sender.waba_id)}/message_templates`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${sender.access_token}`
            },
            body: JSON.stringify(customTpl)
          }
        );
      }

      if (method === 'POST') {
        templates = await provisionWhatsAppTemplates(sender.waba_id, sender.access_token, env.graphVersion);
      } else {
        const rawList = await fetchLiveWabaTemplates(sender.waba_id, sender.access_token, env.graphVersion);
        templates = rawList.map((t) => ({
          id: t.id || '',
          name: t.name || '',
          status: String(t.status || 'PENDING').toUpperCase(),
          category: t.category || 'UTILITY',
          language: t.language || 'en',
          ...(t.rejected_reason && String(t.rejected_reason).toUpperCase() !== 'NONE'
            ? { reason: String(t.rejected_reason) }
            : {})
        }));
      }

      if (sender.integration_id) {
        const { data: curr } = await supabase
          .from('audit_whatsapp_integrations')
          .select('metadata')
          .eq('id', sender.integration_id)
          .single();
        await supabase
          .from('audit_whatsapp_integrations')
          .update({
            metadata: { ...(curr?.metadata || {}), templates, templates_synced_at: new Date().toISOString() },
            updated_at: new Date().toISOString()
          })
          .eq('id', sender.integration_id);
      }

      return sendJson(res, 200, { success: true, templates });
    }

    // 8. GET / POST /api/audit/whatsapp/payment
    if (path === '/api/audit/whatsapp/payment' && (method === 'GET' || method === 'POST')) {
      const { data: rows } = await supabase
        .from('audit_whatsapp_integrations')
        .select('id, waba_id, business_id, encrypted_access_token, metadata')
        .eq('organisation_id', orgRow.id)
        .eq('status', 'active')
        .limit(1);

      const row = rows?.[0];
      if (!row?.waba_id || !row?.encrypted_access_token || !env.encryptionKey) {
        return sendJson(res, 400, { success: false, error: 'No active WhatsApp Business Account connected.' });
      }
      const token = decryptToken(row.encrypted_access_token, env.encryptionKey);
      const payment = await fetchWabaPaymentStatus(row.waba_id, row.business_id, token, env.graphVersion);
      await supabase
        .from('audit_whatsapp_integrations')
        .update({
          metadata: { ...(row.metadata || {}), payment },
          updated_at: new Date().toISOString()
        })
        .eq('id', row.id);

      return sendJson(res, 200, { success: true, payment });
    }

    // 9. GET /api/audit/whatsapp/inbox (Read replies & received WhatsApp documents)
    if (path === '/api/audit/whatsapp/inbox' && method === 'GET') {
      const filterRunId = String(url.searchParams.get('auditRunId') || '').trim();
      const filterPhone = normalizeWhatsappPhone(url.searchParams.get('phone') || '');
      const hasMediaOnly = ['1', 'true'].includes(String(url.searchParams.get('hasMedia') || '').toLowerCase());
      const limitNum = Math.max(1, Math.min(100, Number(url.searchParams.get('limit') || 50)));

      const { data: rows, error: inboxErr } = await supabase
        .from('audit_whatsapp_messages')
        .select('id, audit_run_id, party_name, recipient_phone, direction, message_type, template_name, message_body, delivery_state, error_detail, provider_message_id, reply_to_wamid, fallback_used, metadata, created_at')
        .eq('organisation_id', orgRow.id)
        .order('created_at', { ascending: false })
        .limit(200);

      if (inboxErr) {
        return sendJson(res, 500, { success: false, error: inboxErr.message || 'Could not load WhatsApp inbox.' });
      }

      const filtered = (rows || [])
        .filter((row) => {
          if (filterRunId && filterPhone) {
            const matchRun = row.audit_run_id === filterRunId;
            const matchPhone = normalizeWhatsappPhone(row.recipient_phone) === filterPhone;
            if (!matchRun && !matchPhone) return false;
          } else if (filterRunId && row.audit_run_id !== filterRunId) {
            return false;
          } else if (filterPhone && normalizeWhatsappPhone(row.recipient_phone) !== filterPhone) {
            return false;
          }

          if (hasMediaOnly) {
            const atts = Array.isArray(row.metadata?.attachments) ? row.metadata.attachments : [];
            if (!atts.some((a) => Boolean(a?.storage_path))) return false;
          }
          return true;
        })
        .slice(0, limitNum);

      const windowInfo = filterPhone
        ? await computeWhatsappWindow(supabase, orgRow.id, filterPhone)
        : null;

      return sendJson(res, 200, {
        success: true,
        messages: filtered,
        ...(windowInfo ? { window: windowInfo } : {})
      });
    }

    // 10. POST /api/audit/whatsapp/send (Reply in active 24h window or send template)
    if (path === '/api/audit/whatsapp/send' && method === 'POST') {
      const toPhone = String(body.toPhone || '').trim();
      const textBody = String(body.textBody || body.message || '').trim();
      const templateName = String(body.templateName || '').trim();
      const templateParams = Array.isArray(body.templateParams) ? body.templateParams : [];
      const auditRunId = String(body.auditRunId || '').trim() || null;
      const partyName = String(body.partyName || '').trim();

      if (!toPhone || (!textBody && !templateName)) {
        return sendJson(res, 400, { success: false, error: 'Recipient phone and message text or template are required.' });
      }

      const sendRes = await sendAuditWhatsappMessage({
        supabase,
        orgId: orgRow.id,
        planTier,
        auditRunId,
        partyName,
        toPhone,
        textBody,
        templateName,
        templateParams
      });
      return sendJson(res, sendRes.sent ? 200 : (sendRes.statusCode || 400), {
        success: Boolean(sendRes.sent),
        ...sendRes
      });
    }

    // 11. POST /api/audit/whatsapp/test
    if (path === '/api/audit/whatsapp/test' && method === 'POST') {
      const toPhone = String(body.toPhone || '').trim();
      const customText = String(body.message || '').trim() || `Hello from ${orgRow.organization_name} P3 Audit Control — WhatsApp Cloud API connection test.`;
      const sendRes = await sendAuditWhatsappMessage({
        supabase,
        orgId: orgRow.id,
        planTier,
        partyName: 'Test Recipient',
        toPhone,
        textBody: customText,
        templateName: body.useTemplate ? 'p3_audit_status_update' : '',
        templateParams: body.useTemplate
          ? ['Partner', 'Purchase', 'TEST-01', 'CONNECTED', 'WhatsApp test message from P3 Audit Control.']
          : []
      });
      return sendJson(res, sendRes.sent ? 200 : (sendRes.statusCode || 400), {
        success: Boolean(sendRes.sent),
        ...sendRes
      });
    }

    return sendJson(res, 404, { success: false, error: 'WhatsApp endpoint not found.' });
  } catch (err) {
    return sendJson(res, err?.statusCode || 500, {
      success: false,
      error: err?.message || 'Internal server error'
    });
  }
}

export function attachAuditWhatsappMiddleware(server) {
  server.middlewares.use('/api/audit/whatsapp', (req, res) => {
    const subUrl = req.url || '/';
    const cleanSub = subUrl === '/' ? '' : subUrl;
    const fullPath = `/api/audit/whatsapp${cleanSub.split('?')[0]}`.replace(/\/+$/, '');
    req.url = `/api/audit/whatsapp${subUrl}`;
    handleAuditWhatsappRequest(req, res, fullPath);
  });

  server.middlewares.use('/api/webhooks/whatsapp', (req, res) => {
    const subUrl = req.url || '/';
    const query = subUrl.includes('?') ? subUrl.slice(subUrl.indexOf('?')) : '';
    req.url = `/api/webhooks/whatsapp${query}`;
    handleAuditWhatsappRequest(req, res, '/api/webhooks/whatsapp');
  });
}
