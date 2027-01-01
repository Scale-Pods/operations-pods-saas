import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  computeWhatsappWindow,
  handleAuditWhatsappRequest,
  isWhatsappPlanAllowed,
  normalizeWhatsappPhone,
  resolveOrgWhatsappSender,
  sanitizeTemplateParam,
  sendAuditWhatsappMessage,
  setWhatsappFetchImpl,
  setWhatsappSupabaseClient,
  verifyMetaWebhookSignature
} from '../server/auditWhatsapp.mjs';
import { runAuditDecide, setAuditSupabaseClient } from '../server/auditData.mjs';

function createFakeWaSupabase(initialTables = {}) {
  const tables = structuredClone(initialTables);
  let nextId = 1;
  const field = (row, col) => (col.includes('->>') ? row[col.split('->>')[0]]?.[col.split('->>')[1]] : row[col]);

  function from(name) {
    tables[name] ||= [];
    const filters = [];
    let action = 'select';
    let payload;
    let isSingle = false;
    let orderSpec = null;
    let rowLimit = null;

    const q = {
      select: () => q,
      order: (col, opts = {}) => ((orderSpec = { col, ascending: opts?.ascending !== false }), q),
      limit: (n) => ((rowLimit = Number(n)), q),
      single: () => ((isSingle = true), q),
      maybeSingle: () => ((isSingle = true), q),
      eq: (c, v) => (filters.push((r) => field(r, c) === v), q),
      in: (c, vals) => {
        const set = new Set(Array.isArray(vals) ? vals : []);
        filters.push((r) => set.has(field(r, c)));
        return q;
      },
      insert: (rows) => ((action = 'insert'), (payload = [].concat(rows)), q),
      update: (patch) => ((action = 'update'), (payload = patch), q),
      delete: () => ((action = 'delete'), q),
      upsert: (rows, { onConflict }) => ((action = 'upsert'), (payload = { rows: [].concat(rows), onConflict }), q),
      then(resolve) {
        const match = (r) => filters.every((f) => f(r));
        let data = null;
        if (action === 'insert') {
          data = payload.map((r) => ({ id: r.id || `wa-id-${nextId++}`, created_at: r.created_at || new Date().toISOString(), ...r }));
          tables[name].push(...data);
        } else if (action === 'update') {
          data = tables[name].filter(match);
          data.forEach((r) => Object.assign(r, payload));
        } else if (action === 'delete') {
          tables[name] = tables[name].filter((r) => !match(r));
          data = [];
        } else if (action === 'upsert') {
          const out = [];
          for (const row of payload.rows) {
            const keys = String(payload.onConflict).split(',').map((s) => s.trim());
            const idx = tables[name].findIndex((r) => keys.every((k) => r[k] === row[k]));
            if (idx >= 0) {
              Object.assign(tables[name][idx], row);
              out.push(tables[name][idx]);
            } else {
              const created = { id: row.id || `wa-id-${nextId++}`, created_at: new Date().toISOString(), ...row };
              tables[name].push(created);
              out.push(created);
            }
          }
          data = out;
        } else {
          data = tables[name].filter(match);
          if (orderSpec) {
            const { col, ascending } = orderSpec;
            data = [...data].sort((a, b) => {
              const av = a[col] ?? '';
              const bv = b[col] ?? '';
              return ascending ? (av > bv ? 1 : av < bv ? -1 : 0) : av < bv ? 1 : av > bv ? -1 : 0;
            });
          }
          if (Number.isFinite(rowLimit) && rowLimit > 0) {
            data = data.slice(0, rowLimit);
          }
        }
        resolve({ data: isSingle ? data?.[0] || null : data, error: null });
      }
    };
    return q;
  }

  const storageFiles = new Map();
  const storage = {
    from: (bucket) => ({
      upload: async (path, buf, opts = {}) => {
        storageFiles.set(`${bucket}:${path}`, { buf, opts });
        return { data: { path }, error: null };
      }
    })
  };

  return { tables, from, storage, storageFiles };
}

function makeMockRes() {
  let body = '';
  const headers = {};
  return {
    statusCode: 200,
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
    end(chunk = '') {
      body += chunk;
    },
    json() {
      return JSON.parse(body || '{}');
    },
    text() {
      return body;
    },
    headers
  };
}

test('auditWhatsapp: plan gating allows growth & enterprise, embedded signup encrypts token, fallback & 24h window work, and webhook updates delivery', async () => {
  assert.equal(isWhatsappPlanAllowed('growth'), true);
  assert.equal(isWhatsappPlanAllowed('enterprise'), true);
  assert.equal(isWhatsappPlanAllowed('free'), false);
  assert.equal(isWhatsappPlanAllowed('basic'), false);
  assert.equal(normalizeWhatsappPhone('+91 98765-43210'), '919876543210');
  assert.equal(normalizeWhatsappPhone('9876543210'), '919876543210');
  assert.equal(sanitizeTemplateParam('Line1\nLine2\t   extra'), 'Line1 Line2 extra');

  const orgId = '00000000-0000-4000-8000-000000000777';
  const prevEnv = {
    WHATSAPP_META_APP_ID: process.env.WHATSAPP_META_APP_ID,
    WHATSAPP_META_CONFIG_ID: process.env.WHATSAPP_META_CONFIG_ID,
    WHATSAPP_META_APP_SECRET: process.env.WHATSAPP_META_APP_SECRET,
    WHATSAPP_VERIFY_TOKEN: process.env.WHATSAPP_VERIFY_TOKEN,
    META_TOKEN_ENCRYPTION_KEY: process.env.META_TOKEN_ENCRYPTION_KEY,
    AUDIT_REJECT_WEBHOOK_URL: process.env.AUDIT_REJECT_WEBHOOK_URL
  };

  process.env.WHATSAPP_META_APP_ID = 'test-wa-app-id';
  process.env.WHATSAPP_META_CONFIG_ID = 'test-wa-config-id';
  process.env.WHATSAPP_META_APP_SECRET = 'test-wa-app-secret';
  process.env.WHATSAPP_VERIFY_TOKEN = 'test-verify-tok';
  process.env.META_TOKEN_ENCRYPTION_KEY = 'unit-test-aes-key-secret';
  process.env.AUDIT_REJECT_WEBHOOK_URL = 'https://n8n.example.test/webhook/audit-alert';

  const fakeDb = createFakeWaSupabase({
    crr_organizations: [
      {
        id: orgId,
        organization_name: 'Delta Castings Ltd',
        settings: {
          org_slug: 'delta',
          tables: { audit_runs: 'org_delta_audit_runs', audit_documents: 'org_delta_audit_documents' }
        }
      }
    ],
    audit_legal_entities: [{ id: 'ent-delta', organisation_id: orgId, is_default: true, legal_name: 'Delta Castings Ltd' }],
    audit_stock_books: [{ id: 'bk-delta', organisation_id: orgId, legal_entity_id: 'ent-delta', is_default: true, book_name: 'Main' }],
    audit_profiles: [
      {
        id: 'prof-delta',
        organisation_id: orgId,
        legal_entity_id: 'ent-delta',
        stock_book_id: 'bk-delta',
        plan_tier: 'growth',
        settings: { internal_alerts: [] },
        updated_at: new Date().toISOString()
      }
    ],
    audit_master_parties: [
      {
        id: 'party-v1',
        organisation_id: orgId,
        party_name: 'Shree Steel Co',
        party_type: 'vendor',
        tax_id: '27SHREE1234F1Z5',
        is_approved: true,
        custom_fields: { contact_email: 'ap@shreesteel.example', whatsapp_phone: '+919820011223' }
      }
    ],
    org_delta_audit_runs: [
      {
        id: 'run-delta-1',
        organisation_id: orgId,
        legal_entity_id: 'ent-delta',
        stock_book_id: 'bk-delta',
        audit_type: 'purchase',
        reference_key: 'PUR-01',
        overall_status: 'mismatch',
        risk_tier: 'medium',
        approval_status: 'pending',
        current_approval_level: 0,
        required_approval_levels: 1,
        metadata: { extracted_reference_key: 'INV-881', rejection_count: 0 }
      }
    ],
    org_delta_audit_documents: [
      {
        id: 'doc-delta-1',
        organisation_id: orgId,
        audit_run_id: 'run-delta-1',
        doc_type: 'invoice',
        party_name: 'Shree Steel Co',
        party_tax_id: '27SHREE1234F1Z5',
        doc_number: 'INV-881',
        status: 'active'
      }
    ],
    org_delta_audit_checks: [
      {
        audit_run_id: 'run-delta-1',
        check_label: 'Quantity Match',
        status: 'mismatch',
        variance_explanation: '1200 KG vs 1000 KG'
      }
    ],
    org_delta_audit_exceptions: [],
    org_delta_audit_approvals: [],
    audit_whatsapp_integrations: [],
    audit_whatsapp_messages: []
  });

  const graphCalls = [];
  const origFetch = globalThis.fetch;
  setWhatsappSupabaseClient(fakeDb);
  setAuditSupabaseClient(fakeDb);

  let metaTemplatesState = [];
  const mockFetch = async (url, opts = {}) => {
    const u = String(url);
    const parsedBody = typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body || null;
    graphCalls.push({ url: u, method: opts.method || 'GET', headers: opts.headers || {}, body: parsedBody });

    if (u.includes('/oauth/access_token')) {
      return new Response(JSON.stringify({ access_token: 'client-waba-secret-token-123' }), { status: 200 });
    }
    if (u.includes('/109876543210?fields=')) {
      return new Response(JSON.stringify({ id: '109876543210', display_phone_number: '+91 98111 22334', verified_name: 'Delta Castings WA' }), { status: 200 });
    }
    if (u.includes('/subscribed_apps') || u.includes('/register')) {
      return new Response(JSON.stringify({ success: true }), { status: 200 });
    }
    if (u.includes('/message_templates') && (opts.method || 'GET') === 'GET') {
      return new Response(JSON.stringify({ data: metaTemplatesState }), { status: 200 });
    }
    if (u.includes('/message_templates') && opts.method === 'POST') {
      const created = {
        id: `tpl-${parsedBody.name}`,
        name: parsedBody.name,
        status: 'APPROVED',
        category: parsedBody.category,
        language: parsedBody.language
      };
      metaTemplatesState = [...metaTemplatesState.filter((t) => t.name !== created.name), created];
      return new Response(JSON.stringify({ id: created.id, status: created.status }), { status: 200 });
    }
    if (u.includes('/tpl-') && opts.method === 'POST') {
      const tplId = u.split('/').pop()?.split('?')[0];
      metaTemplatesState = metaTemplatesState.map((t) =>
        t.id === tplId ? { ...t, status: 'PENDING', rejected_reason: undefined } : t
      );
      return new Response(JSON.stringify({ success: true, id: tplId }), { status: 200 });
    }
    if (u.includes('/activities')) {
      return new Response(JSON.stringify({ data: [{ event_name: 'BILLING_ADDED', event_time: '2026-12-28T00:00:00Z' }] }), { status: 200 });
    }
    if (u.includes('account_review_status')) {
      return new Response(JSON.stringify({ id: '9988776655', account_review_status: 'APPROVED' }), { status: 200 });
    }
    if (u.includes('/media-rev-1')) {
      return new Response(
        JSON.stringify({ id: 'media-rev-1', url: 'https://lookaside.fbsbx.com/wa-media/revised_invoice.pdf', mime_type: 'application/pdf' }),
        { status: 200 }
      );
    }
    if (u.includes('lookaside.fbsbx.com/wa-media/')) {
      return new Response(Buffer.from('%PDF-1.4\n%revised-wa-invoice\n'), { status: 200 });
    }
    if (u.includes('/messages')) {
      return new Response(JSON.stringify({ messages: [{ id: `wamid.msg_${graphCalls.length}`, message_status: 'sent' }] }), { status: 200 });
    }
    if (u.includes('n8n.example.test')) {
      return new Response(JSON.stringify({ received: true }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  setWhatsappFetchImpl(mockFetch);
  globalThis.fetch = mockFetch;

  try {
    // 1. Config endpoint returns public IDs without secrets
    const cfgRes = makeMockRes();
    await handleAuditWhatsappRequest({ method: 'GET', url: '/api/audit/whatsapp/config' }, cfgRes, '/api/audit/whatsapp/config');
    assert.equal(cfgRes.statusCode, 200);
    assert.equal(cfgRes.json().app_id, 'test-wa-app-id');
    assert.equal(cfgRes.json().config_id, 'test-wa-config-id');
    assert.equal(cfgRes.json().is_configured, true);
    assert.equal(JSON.stringify(cfgRes.json()).includes('test-wa-app-secret'), false);

    // 2. Before signup: no client WABA connected -> resolveOrgWhatsappSender returns null (no platform fallback)
    const noSender = await resolveOrgWhatsappSender(fakeDb, orgId, 'growth');
    assert.equal(noSender, null);

    // 3. Attempting send before connect cleanly skips without platform fallback
    const skippedSend = await sendAuditWhatsappMessage({
      supabase: fakeDb,
      orgId,
      planTier: 'growth',
      toPhone: '+919820011223',
      textBody: 'Hello plain text'
    });
    assert.equal(skippedSend.sent, false);
    assert.equal(skippedSend.skipped, true);

    // 4. Growth plan Embedded Signup succeeds, encrypts token, subscribes, provisions templates
    const signupRes = makeMockRes();
    await handleAuditWhatsappRequest(
      {
        method: 'POST',
        url: '/api/audit/whatsapp/embedded-signup',
        body: { orgId, code: 'oauth-code-123', waba_id: '9988776655', phone_number_id: '109876543210', business_id: 'biz-77' }
      },
      signupRes,
      '/api/audit/whatsapp/embedded-signup'
    );
    assert.equal(signupRes.statusCode, 200);
    const saved = signupRes.json().integration;
    assert.equal(saved.phone_number, '+91 98111 22334');
    assert.equal(saved.verified_name, 'Delta Castings WA');
    assert.equal(saved.metadata.templates.length, 2);
    assert.equal(saved.metadata.payment.has_billing_activity, true);
    assert.equal(JSON.stringify(signupRes.json()).includes('client-waba-secret-token-123'), false);

    // Token persisted in DB is encrypted (iv:tag:ciphertext), NOT plaintext
    assert.notEqual(fakeDb.tables.audit_whatsapp_integrations[0].encrypted_access_token, 'client-waba-secret-token-123');
    assert.equal(fakeDb.tables.audit_whatsapp_integrations[0].encrypted_access_token.split(':').length, 3);

    // Free-form text while 24h window is closed returns 409 whatsapp_window_closed
    const closedSend = await sendAuditWhatsappMessage({
      supabase: fakeDb,
      orgId,
      planTier: 'growth',
      toPhone: '+919820011223',
      textBody: 'Hello plain text'
    });
    assert.equal(closedSend.sent, false);
    assert.equal(closedSend.statusCode, 409);
    assert.equal(closedSend.code, 'whatsapp_window_closed');

    // Now sender resolves tenant's connected WABA
    const tenantSender = await resolveOrgWhatsappSender(fakeDb, orgId, 'growth');
    assert.equal(tenantSender.is_fallback, false);
    assert.equal(tenantSender.phone_number_id, '109876543210');
    assert.equal(tenantSender.access_token, 'client-waba-secret-token-123');

    // 5. Rejecting a P3 audit sends WhatsApp directly via tenant WABA template + logs wamid, and sends ONLY email via n8n webhook
    const rejectRes = await runAuditDecide({
      orgId,
      orgSlug: 'delta',
      runId: 'run-delta-1',
      decision: 'reject',
      rejectionReason: 'Quantity variance exceeded tolerance'
    });
    assert.equal(rejectRes.success, true);
    assert.equal(rejectRes.results[0].notification.sent, true);
    assert.equal(rejectRes.results[0].notification.whatsapp_direct.sent, true);
    assert.equal(rejectRes.results[0].notification.whatsapp_direct.fallback_used, false);
    assert.equal(rejectRes.results[0].notification.whatsapp_direct.message_type, 'template');

    const tplMsgCall = graphCalls.find((c) => c.url.includes('/messages') && c.body?.type === 'template');
    assert.ok(tplMsgCall);
    assert.equal(tplMsgCall.body.template.name, 'p3_audit_rejected');
    assert.equal(tplMsgCall.body.template.components[0].parameters.length, 6);

    const sentWamid = rejectRes.results[0].notification.whatsapp_direct.wamid;
    const n8nCall = graphCalls.find((c) => c.url.includes('n8n.example.test'));
    assert.ok(n8nCall);
    assert.equal(n8nCall.body.whatsapp_dispatched_directly, true);
    assert.deepEqual(n8nCall.body.channels, ['email']);

    // 6. Webhook GET verification + POST HMAC verification + status callback + inbound opening 24h window
    const challengeRes = makeMockRes();
    await handleAuditWhatsappRequest(
      { method: 'GET', url: '/api/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=test-verify-tok&hub.challenge=991122' },
      challengeRes,
      '/api/webhooks/whatsapp'
    );
    assert.equal(challengeRes.statusCode, 200);
    assert.equal(challengeRes.text(), '991122');

    const webhookPayload = JSON.stringify({
      entry: [
        {
          id: '9988776655',
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: '109876543210' },
                statuses: [{ id: sentWamid, status: 'delivered', recipient_id: '919820011223' }],
                messages: [{ from: '919820011223', id: 'wamid.inbound_1', type: 'text', text: { body: 'Sending revised invoice now' } }],
                contacts: [{ profile: { name: 'Shree Steel Accounts' } }]
              }
            }
          ]
        }
      ]
    });

    const badSigRes = makeMockRes();
    await handleAuditWhatsappRequest(
      { method: 'POST', url: '/api/webhooks/whatsapp', headers: { 'x-hub-signature-256': 'sha256=deadbeef' }, rawBody: Buffer.from(webhookPayload) },
      badSigRes,
      '/api/webhooks/whatsapp'
    );
    assert.equal(badSigRes.statusCode, 401);

    const sig = 'sha256=' + crypto.createHmac('sha256', 'test-wa-app-secret').update(Buffer.from(webhookPayload)).digest('hex');
    assert.equal(verifyMetaWebhookSignature(Buffer.from(webhookPayload), sig, 'test-wa-app-secret'), true);

    const goodHookRes = makeMockRes();
    await handleAuditWhatsappRequest(
      { method: 'POST', url: '/api/webhooks/whatsapp', headers: { 'x-hub-signature-256': sig }, rawBody: Buffer.from(webhookPayload) },
      goodHookRes,
      '/api/webhooks/whatsapp'
    );
    assert.equal(goodHookRes.statusCode, 200);

    const deliveredMsg = fakeDb.tables.audit_whatsapp_messages.find((m) => m.provider_message_id === sentWamid);
    assert.equal(deliveredMsg.delivery_state, 'delivered');

    // Inbound message opened the 24-hour window so free-form text now succeeds
    const win = await computeWhatsappWindow(fakeDb, orgId, '+919820011223');
    assert.equal(win.open, true);
    const openSend = await sendAuditWhatsappMessage({
      supabase: fakeDb,
      orgId,
      planTier: 'growth',
      toPhone: '+919820011223',
      textBody: 'Thanks, we will re-verify once uploaded.'
    });
    assert.equal(openSend.sent, true);
    assert.equal(openSend.message_type, 'text');

    // 6aa. Inbound document media message downloads from Meta, stores into Supabase Storage, links audit_run_id, and surfaces via inbox + send API
    const mediaHookPayload = JSON.stringify({
      entry: [
        {
          id: '9988776655',
          changes: [
            {
              field: 'messages',
              value: {
                metadata: { phone_number_id: '109876543210' },
                messages: [
                  {
                    from: '919820011223',
                    id: 'wamid.inbound_doc_1',
                    context: { id: sentWamid },
                    type: 'document',
                    document: {
                      id: 'media-rev-1',
                      mime_type: 'application/pdf',
                      filename: 'revised_invoice.pdf',
                      caption: 'Updated invoice with corrected qty'
                    }
                  }
                ],
                contacts: [{ profile: { name: 'Shree Steel Accounts' } }]
              }
            }
          ]
        }
      ]
    });
    const mediaSig = 'sha256=' + crypto.createHmac('sha256', 'test-wa-app-secret').update(Buffer.from(mediaHookPayload)).digest('hex');
    const mediaHookRes = makeMockRes();
    await handleAuditWhatsappRequest(
      { method: 'POST', url: '/api/webhooks/whatsapp', headers: { 'x-hub-signature-256': mediaSig }, rawBody: Buffer.from(mediaHookPayload) },
      mediaHookRes,
      '/api/webhooks/whatsapp'
    );
    assert.equal(mediaHookRes.statusCode, 200);

    const mediaMsg = fakeDb.tables.audit_whatsapp_messages.find((m) => m.provider_message_id === 'wamid.inbound_doc_1');
    assert.ok(mediaMsg);
    assert.equal(mediaMsg.audit_run_id, 'run-delta-1');
    assert.equal(mediaMsg.message_body, 'Updated invoice with corrected qty');
    assert.equal(mediaMsg.metadata?.attachments?.length, 1);
    const savedStoragePath = mediaMsg.metadata.attachments[0].storage_path;
    assert.ok(savedStoragePath.startsWith('org_delta/whatsapp_inbound/'));
    assert.ok(fakeDb.storageFiles.has(`audit-documents:${savedStoragePath}`));

    const inboxMediaRes = makeMockRes();
    await handleAuditWhatsappRequest(
      { method: 'GET', url: `/api/audit/whatsapp/inbox?orgId=${encodeURIComponent(orgId)}&hasMedia=1` },
      inboxMediaRes,
      '/api/audit/whatsapp/inbox'
    );
    assert.equal(inboxMediaRes.statusCode, 200);
    assert.equal(inboxMediaRes.json().messages.length, 1);
    assert.equal(inboxMediaRes.json().messages[0].metadata.attachments[0].file_name, 'revised_invoice.pdf');

    const inboxThreadRes = makeMockRes();
    await handleAuditWhatsappRequest(
      { method: 'GET', url: `/api/audit/whatsapp/inbox?orgId=${encodeURIComponent(orgId)}&auditRunId=run-delta-1&phone=${encodeURIComponent('+919820011223')}` },
      inboxThreadRes,
      '/api/audit/whatsapp/inbox'
    );
    assert.equal(inboxThreadRes.statusCode, 200);
    assert.equal(inboxThreadRes.json().window?.open, true);
    assert.ok(inboxThreadRes.json().messages.length >= 2);

    const replyApiRes = makeMockRes();
    await handleAuditWhatsappRequest(
      { method: 'POST', url: '/api/audit/whatsapp/send', body: { orgId, toPhone: '+919820011223', auditRunId: 'run-delta-1', textBody: 'Received your revised PDF, running audit now.' } },
      replyApiRes,
      '/api/audit/whatsapp/send'
    );
    assert.equal(replyApiRes.statusCode, 200);
    assert.equal(replyApiRes.json().sent, true);

    // 6b. Live status sync detects Meta REJECTED template, blocks template send when 24h window is closed, and Sync/Provision auto-resubmits it
    metaTemplatesState = metaTemplatesState.map((t) =>
      t.name === 'p3_audit_rejected' ? { ...t, status: 'REJECTED', rejected_reason: 'TAG_CONTENT_MISMATCH' } : t
    );

    const statusSyncRes = makeMockRes();
    await handleAuditWhatsappRequest(
      { method: 'GET', url: `/api/audit/whatsapp/status?orgId=${encodeURIComponent(orgId)}` },
      statusSyncRes,
      '/api/audit/whatsapp/status'
    );
    assert.equal(statusSyncRes.statusCode, 200);
    const rejectedSynced = statusSyncRes.json().integration.metadata.templates.find((t) => t.name === 'p3_audit_rejected');
    assert.equal(rejectedSynced.status, 'REJECTED');
    assert.equal(rejectedSynced.reason, 'TAG_CONTENT_MISMATCH');

    const blockedTemplateSend = await sendAuditWhatsappMessage({
      supabase: fakeDb,
      orgId,
      planTier: 'growth',
      toPhone: '+919820099999',
      templateName: 'p3_audit_rejected',
      templateParams: ['Shree Steel', 'Purchase', 'PA-2026-0001', '1', 'Quantity mismatch', 'Check variance']
    });
    assert.equal(blockedTemplateSend.sent, false);
    assert.equal(blockedTemplateSend.statusCode, 400);
    assert.equal(blockedTemplateSend.code, 'template_blocked');

    const resubmitRes = makeMockRes();
    await handleAuditWhatsappRequest(
      { method: 'POST', url: '/api/audit/whatsapp/templates', body: { orgId } },
      resubmitRes,
      '/api/audit/whatsapp/templates'
    );
    assert.equal(resubmitRes.statusCode, 200);
    const editPostCall = graphCalls.find((c) => c.url.includes('/tpl-p3_audit_rejected') && c.method === 'POST');
    assert.ok(editPostCall);
    const resubmittedTpl = resubmitRes.json().templates.find((t) => t.name === 'p3_audit_rejected');
    assert.equal(resubmittedTpl.status, 'PENDING');

    // 7. Disconnect removes tenant WABA and clears sender (no fallback)
    const delRes = makeMockRes();
    await handleAuditWhatsappRequest(
      { method: 'DELETE', url: '/api/audit/whatsapp', body: { orgId } },
      delRes,
      '/api/audit/whatsapp'
    );
    assert.equal(delRes.statusCode, 200);
    const afterDisconnect = await resolveOrgWhatsappSender(fakeDb, orgId, 'growth');
    assert.equal(afterDisconnect, null);
  } finally {
    setWhatsappSupabaseClient(null);
    setAuditSupabaseClient(null);
    setWhatsappFetchImpl(null);
    globalThis.fetch = origFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
