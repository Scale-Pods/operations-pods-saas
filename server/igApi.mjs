import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { requireAuthenticatedOrgMember } from './metaApi.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REQUIRED_SCOPES = ['instagram_business_basic', 'instagram_business_manage_messages'];
const DEFAULT_IG_GRAPH_VERSION = 'v27.0';
const SEND_TIMEOUT_MS = 20_000;
const PAGE_SIZE = 30;

function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    const err = new Error('Server Supabase configuration is missing.');
    err.statusCode = 500;
    throw err;
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function getIgConfig() {
  const appId = process.env.INSTAGRAM_APP_ID;
  const appSecret = process.env.INSTAGRAM_APP_SECRET;
  const redirectUri = process.env.INSTAGRAM_REDIRECT_URI;
  const graphVersion = process.env.IG_GRAPH_VERSION || DEFAULT_IG_GRAPH_VERSION;
  const n8nSendUrl = process.env.N8N_IG_SEND_URL;
  const sendSecret = process.env.IG_SEND_SECRET;
  return { appId, appSecret, redirectUri, graphVersion, n8nSendUrl, sendSecret };
}

function sendJson(res, status, body) {
  if (res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

async function readJsonBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
    if (Buffer.isBuffer(req.body)) return JSON.parse(req.body.toString('utf8') || '{}');
    return req.body || {};
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function requireAdminRole(member) {
  if (member?.role !== 'owner' && member?.role !== 'admin') {
    const err = new Error('Only organisation owners or admins can manage Instagram connections.');
    err.statusCode = 403;
    err.code = '403';
    throw err;
  }
}

function makeError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

async function requireSessionUser(req, supabase) {
  const authHeader = (req.headers?.authorization || '').toString();
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw makeError(401, '401', 'Authentication required.');
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user?.id) {
    throw makeError(401, '401', 'Invalid or expired authentication token.');
  }
  return data.user;
}

async function handleStartConnect(req, supabase) {
  const body = await readJsonBody(req);
  const orgId = body?.orgId;
  const { user, member } = await requireAuthenticatedOrgMember(req, supabase, orgId);
  requireAdminRole(member);

  const { appId, redirectUri } = getIgConfig();
  if (!appId || !redirectUri) {
    throw makeError(500, 'unknown', 'Instagram OAuth environment variables are not configured.');
  }

  const state = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  const { error: insertErr } = await supabase.from('cc_ig_oauth_states').insert({
    state,
    org_id: orgId,
    user_id: user.id,
    expires_at: expiresAt,
  });

  if (insertErr) {
    throw makeError(500, 'unknown', 'Failed to initialize Instagram connection state.');
  }

  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: REQUIRED_SCOPES.join(','),
    state,
  });

  return {
    status: 200,
    body: {
      success: true,
      authorizeUrl: `https://www.instagram.com/oauth/authorize?${params.toString()}`,
    },
  };
}

function parseTokenExchangeResponse(raw) {
  const item = Array.isArray(raw?.data) && raw.data.length > 0 ? raw.data[0] : raw;
  const accessToken = item?.access_token;
  const userId = item?.user_id ? String(item.user_id) : null;
  let permissions = item?.permissions || [];
  if (typeof permissions === 'string') {
    permissions = permissions.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return { accessToken, userId, permissions };
}

async function handleCompleteConnect(req, supabase) {
  const body = await readJsonBody(req);
  const rawCode = typeof body?.code === 'string' ? body.code : '';
  const state = typeof body?.state === 'string' ? body.state.trim() : '';
  const replaceExisting = Boolean(body?.replaceExisting);

  const sessionUser = await requireSessionUser(req, supabase);
  if (!rawCode || !state) {
    throw makeError(400, 'invalid_state', 'Missing authorization code or state.');
  }

  const { data: stateRow, error: stateErr } = await supabase
    .from('cc_ig_oauth_states')
    .select('state, org_id, user_id, expires_at, used_at')
    .eq('state', state)
    .maybeSingle();

  if (stateErr || !stateRow) {
    throw makeError(400, 'invalid_state', 'Invalid or expired Instagram authorization state.');
  }
  if (stateRow.used_at) {
    throw makeError(400, 'invalid_state', 'This Instagram authorization link has already been used.');
  }
  if (new Date(stateRow.expires_at).getTime() <= Date.now()) {
    throw makeError(400, 'invalid_state', 'This Instagram authorization link has expired.');
  }
  if (stateRow.user_id !== sessionUser.id) {
    throw makeError(403, '403', 'This authorization link belongs to a different user.');
  }

  // Atomically mark used_at
  const { data: claimed, error: claimErr } = await supabase
    .from('cc_ig_oauth_states')
    .update({ used_at: new Date().toISOString() })
    .eq('state', state)
    .is('used_at', null)
    .select('org_id')
    .maybeSingle();

  if (claimErr || !claimed) {
    throw makeError(400, 'invalid_state', 'This Instagram authorization link has already been used.');
  }

  const orgId = claimed.org_id;
  const { member } = await requireAuthenticatedOrgMember(req, supabase, orgId);
  requireAdminRole(member);

  const { appId, appSecret, redirectUri, graphVersion } = getIgConfig();
  if (!appId || !appSecret || !redirectUri) {
    throw makeError(500, 'unknown', 'Instagram OAuth environment variables are not configured.');
  }

  const code = rawCode.replace(/#_$/, '');

  // 1. Exchange code for short-lived token
  const formBody = new URLSearchParams({
    client_id: appId,
    client_secret: appSecret,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
    code,
  });

  const tokenRes = await fetch('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody.toString(),
  });
  const tokenJson = await tokenRes.json().catch(() => ({}));
  if (!tokenRes.ok) {
    const msg = tokenJson?.error_message || tokenJson?.error?.message || 'Failed to exchange Instagram code.';
    if (/professional|business|creator/i.test(msg)) {
      throw makeError(400, 'not_professional_account', 'A Business or Creator Instagram account is required.');
    }
    throw makeError(400, 'unknown', msg);
  }

  const { accessToken: shortToken, permissions } = parseTokenExchangeResponse(tokenJson);
  if (!shortToken) {
    throw makeError(400, 'unknown', 'Instagram did not return an access token.');
  }

  const missingPerms = REQUIRED_SCOPES.filter((s) => !permissions.includes(s));
  if (missingPerms.length > 0) {
    throw makeError(
      400,
      'permission_missing',
      `Missing required Instagram permission(s): ${missingPerms.join(', ')}.`
    );
  }

  // 2. Exchange for long-lived token
  const exchangeUrl = new URL('https://graph.instagram.com/access_token');
  exchangeUrl.searchParams.set('grant_type', 'ig_exchange_token');
  exchangeUrl.searchParams.set('client_secret', appSecret);
  exchangeUrl.searchParams.set('access_token', shortToken);

  const longRes = await fetch(exchangeUrl.toString());
  const longJson = await longRes.json().catch(() => ({}));
  if (!longRes.ok || !longJson?.access_token) {
    throw makeError(400, 'unknown', 'Failed to obtain long-lived Instagram token.');
  }
  const longToken = longJson.access_token;
  const expiresInSec = Number(longJson.expires_in || 5184000);
  const now = new Date();
  const tokenExpiresAt = new Date(now.getTime() + expiresInSec * 1000).toISOString();

  // 3. Fetch /me?fields=user_id,username
  const meUrl = `https://graph.instagram.com/${graphVersion}/me?fields=user_id,username`;
  const meRes = await fetch(meUrl, {
    headers: { Authorization: `Bearer ${longToken}` },
  });
  const meJson = await meRes.json().catch(() => ({}));
  if (!meRes.ok || !meJson?.user_id) {
    throw makeError(400, 'not_professional_account', 'Could not verify Instagram Business/Creator profile.');
  }

  const igUserId = String(meJson.user_id);
  const username = meJson.username || '';

  // 4. Check if ig_user_id belongs to another organisation
  const { data: existingByIg } = await supabase
    .from('cc_ig_accounts')
    .select('org_id')
    .eq('ig_user_id', igUserId)
    .maybeSingle();

  if (existingByIg && existingByIg.org_id !== orgId) {
    throw makeError(409, 'account_in_use', 'This Instagram account is already connected to another organisation.');
  }

  // 5. Check if this org already has a different account
  const { data: existingByOrg } = await supabase
    .from('cc_ig_accounts')
    .select('ig_user_id, username')
    .eq('org_id', orgId)
    .maybeSingle();

  if (existingByOrg && existingByOrg.ig_user_id && existingByOrg.ig_user_id !== igUserId && !replaceExisting) {
    return {
      status: 409,
      body: {
        success: false,
        code: 'confirm_replace',
        error: `This organisation is currently connected to @${existingByOrg.username || existingByOrg.ig_user_id}. Connecting @${username} will delete its existing Instagram history.`,
        existingUsername: existingByOrg.username,
        newUsername: username,
      },
    };
  }

  // 6. Subscribe to webhooks
  const subUrl = `https://graph.instagram.com/${graphVersion}/me/subscribed_apps?subscribed_fields=messages,messaging_postbacks`;
  const subRes = await fetch(subUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${longToken}` },
  });
  if (!subRes.ok) {
    throw makeError(502, 'subscription_failed', 'Failed to subscribe to Instagram messaging webhooks.');
  }

  // 7. If replacing a different account, delete old history for this org
  if (existingByOrg && existingByOrg.ig_user_id && existingByOrg.ig_user_id !== igUserId && replaceExisting) {
    await supabase.from('cc_ig_messages').delete().eq('org_id', orgId);
    await supabase.from('cc_ig_conversations').delete().eq('org_id', orgId);
  }

  // 8. Save account
  const { error: upsertErr } = await supabase.from('cc_ig_accounts').upsert(
    {
      org_id: orgId,
      ig_user_id: igUserId,
      username,
      access_token: longToken,
      token_expires_at: tokenExpiresAt,
      token_refreshed_at: now.toISOString(),
      status: 'connected',
      last_error: null,
    },
    { onConflict: 'org_id' }
  );

  if (upsertErr) {
    throw makeError(500, 'unknown', 'Failed to save Instagram account connection.');
  }

  return {
    status: 200,
    body: {
      success: true,
      account: {
        username,
        status: 'connected',
        token_expires_at: tokenExpiresAt,
        last_error: null,
      },
    },
  };
}

async function handleStatus(req, supabase, url) {
  const orgId = url.searchParams.get('orgId');
  const { member } = await requireAuthenticatedOrgMember(req, supabase, orgId);

  const { data: account, error } = await supabase
    .from('cc_ig_accounts')
    .select('username, status, token_expires_at, last_error')
    .eq('org_id', orgId)
    .maybeSingle();

  if (error) {
    throw makeError(500, 'unknown', 'Failed to load Instagram connection status.');
  }

  if (!account) {
    return { status: 200, body: { success: true, role: member.role, account: null } };
  }

  let effectiveStatus = account.status;
  if (
    effectiveStatus === 'connected' &&
    account.token_expires_at &&
    new Date(account.token_expires_at).getTime() <= Date.now()
  ) {
    effectiveStatus = 'reauth_required';
  }

  return {
    status: 200,
    body: {
      success: true,
      role: member.role,
      account: {
        username: account.username,
        status: effectiveStatus,
        token_expires_at: account.token_expires_at,
        last_error: account.last_error,
      },
    },
  };
}

async function handleDisconnect(req, supabase) {
  const body = await readJsonBody(req);
  const orgId = body?.orgId;
  const { member } = await requireAuthenticatedOrgMember(req, supabase, orgId);
  requireAdminRole(member);

  const { data: account } = await supabase
    .from('cc_ig_accounts')
    .select('access_token')
    .eq('org_id', orgId)
    .maybeSingle();

  if (account?.access_token) {
    const { graphVersion } = getIgConfig();
    try {
      await fetch(`https://graph.instagram.com/${graphVersion}/me/subscribed_apps`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${account.access_token}` },
      });
    } catch {
      // Proceed with local disconnect even if remote unsubscribe fails
    }
  }

  const { error: updateErr } = await supabase
    .from('cc_ig_accounts')
    .update({ status: 'disconnected', access_token: null, last_error: null })
    .eq('org_id', orgId);

  if (updateErr) {
    throw makeError(500, 'unknown', 'Failed to disconnect Instagram account.');
  }

  return { status: 200, body: { success: true } };
}

async function handleListConversations(req, supabase, url) {
  const orgId = url.searchParams.get('orgId');
  const cursor = url.searchParams.get('cursor');
  await requireAuthenticatedOrgMember(req, supabase, orgId);

  let query = supabase
    .from('cc_ig_conversations')
    .select('*')
    .eq('org_id', orgId)
    .neq('hidden', true)
    .order('last_message_at', { ascending: false })
    .limit(PAGE_SIZE + 1);

  if (cursor) {
    query = query.lt('last_message_at', cursor);
  }

  const { data, error } = await query;
  if (error) throw makeError(500, 'unknown', 'Failed to load conversations.');

  const rows = data || [];
  const hasMore = rows.length > PAGE_SIZE;
  const items = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
  const nextCursor = hasMore ? items[items.length - 1]?.last_message_at || null : null;

  return { status: 200, body: { success: true, conversations: items, nextCursor } };
}

async function handleListMessages(req, supabase, url) {
  const orgId = url.searchParams.get('orgId');
  const conversationId = url.searchParams.get('conversationId');
  const cursor = url.searchParams.get('cursor');
  await requireAuthenticatedOrgMember(req, supabase, orgId);

  if (!conversationId || !UUID_RE.test(conversationId)) {
    throw makeError(400, 'not_found', 'Valid conversationId is required.');
  }

  const { data: conv } = await supabase
    .from('cc_ig_conversations')
    .select('id')
    .eq('id', conversationId)
    .eq('org_id', orgId)
    .maybeSingle();

  if (!conv) {
    throw makeError(404, 'not_found', 'Conversation not found.');
  }

  let query = supabase
    .from('cc_ig_messages')
    .select('*')
    .eq('org_id', orgId)
    .eq('conversation_id', conversationId)
    .neq('hidden', true)
    .order('created_at', { ascending: true })
    .limit(PAGE_SIZE + 1);

  if (cursor) {
    query = query.gt('created_at', cursor);
  }

  const { data, error } = await query;
  if (error) throw makeError(500, 'unknown', 'Failed to load messages.');

  const rows = data || [];
  const hasMore = rows.length > PAGE_SIZE;
  const items = hasMore ? rows.slice(0, PAGE_SIZE) : rows;
  const nextCursor = hasMore ? items[items.length - 1]?.created_at || null : null;

  return { status: 200, body: { success: true, messages: items, nextCursor } };
}

async function handleSend(req, supabase) {
  const body = await readJsonBody(req);
  const { orgId, conversationId, text, clientRequestId } = body || {};
  const { user } = await requireAuthenticatedOrgMember(req, supabase, orgId);

  if (!conversationId || !UUID_RE.test(conversationId)) {
    throw makeError(400, 'not_found', 'Valid conversationId is required.');
  }

  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (!trimmed) {
    throw makeError(400, 'empty', 'Message cannot be empty.');
  }
  if (Buffer.byteLength(text, 'utf8') > 1000) {
    throw makeError(400, 'too_long', 'Message exceeds the 1000-byte Instagram limit.');
  }

  const { data: conv } = await supabase
    .from('cc_ig_conversations')
    .select('id, window_expires_at')
    .eq('id', conversationId)
    .eq('org_id', orgId)
    .maybeSingle();

  if (!conv) {
    throw makeError(404, 'not_found', 'Conversation not found.');
  }
  if (conv.window_expires_at && new Date(conv.window_expires_at).getTime() <= Date.now()) {
    throw makeError(400, 'window_closed', 'The 24-hour messaging window has closed.');
  }

  const { n8nSendUrl, sendSecret } = getIgConfig();
  if (!n8nSendUrl || !sendSecret) {
    throw makeError(500, 'unknown', 'Instagram send webhook is not configured.');
  }

  try {
    const res = await fetch(n8nSendUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ig-secret': sendSecret,
      },
      body: JSON.stringify({
        orgId,
        conversationId,
        text,
        requestId: clientRequestId,
        userId: user.id,
      }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = data?.code || (res.status === 409 ? 'duplicate' : 'unknown');
      throw makeError(res.status, code, data?.error || 'Failed to send Instagram message.');
    }

    return { status: 200, body: { success: true, ...data } };
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw makeError(504, 'unknown', 'Send timed out. Check Instagram before resending.');
    }
    if (err?.statusCode) throw err;
    throw makeError(502, 'network', 'Network error while sending message.');
  }
}

async function handleHideMessage(req, supabase) {
  const body = await readJsonBody(req);
  const { orgId, messageId } = body || {};
  await requireAuthenticatedOrgMember(req, supabase, orgId);

  if (!messageId || !UUID_RE.test(messageId)) {
    throw makeError(400, 'not_found', 'Valid messageId is required.');
  }

  const { data: msg } = await supabase
    .from('cc_ig_messages')
    .select('id')
    .eq('id', messageId)
    .eq('org_id', orgId)
    .maybeSingle();

  if (!msg) {
    throw makeError(404, 'not_found', 'Message not found.');
  }

  const { error } = await supabase
    .from('cc_ig_messages')
    .update({ hidden: true })
    .eq('id', messageId)
    .eq('org_id', orgId);

  if (error) {
    throw makeError(500, 'unknown', 'Failed to hide message.');
  }

  return { status: 200, body: { success: true } };
}

export async function handleIgRequest(req, res, path) {
  try {
    const supabase = getSupabaseAdmin();
    const url = new URL(req.url || '/', 'http://localhost');
    let result;

    if (path === '/api/ig/connect/start' && req.method === 'POST') {
      result = await handleStartConnect(req, supabase);
    } else if (path === '/api/ig/connect/complete' && req.method === 'POST') {
      result = await handleCompleteConnect(req, supabase);
    } else if (path === '/api/ig/status' && req.method === 'GET') {
      result = await handleStatus(req, supabase, url);
    } else if (path === '/api/ig/disconnect' && req.method === 'POST') {
      result = await handleDisconnect(req, supabase);
    } else if (path === '/api/ig/conversations' && req.method === 'GET') {
      result = await handleListConversations(req, supabase, url);
    } else if (path === '/api/ig/messages' && req.method === 'GET') {
      result = await handleListMessages(req, supabase, url);
    } else if (path === '/api/ig/send' && req.method === 'POST') {
      result = await handleSend(req, supabase);
    } else if (path === '/api/ig/messages/hide' && req.method === 'POST') {
      result = await handleHideMessage(req, supabase);
    } else {
      return sendJson(res, 404, { success: false, code: 'not_found', error: 'Instagram endpoint not found.' });
    }

    return sendJson(res, result.status, result.body);
  } catch (err) {
    const status = err?.statusCode || 500;
    const code = err?.code || (status === 401 ? '401' : status === 403 ? '403' : 'unknown');
    return sendJson(res, status, {
      success: false,
      code,
      error: err?.message || 'Internal server error.',
    });
  }
}

export function attachIgMiddleware(server) {
  server.middlewares.use('/api/ig', (req, res) => {
    const url = new URL(req.url || '/', 'http://localhost');
    const fullPath = `/api/ig${url.pathname === '/' ? '' : url.pathname}`;
    handleIgRequest(req, res, fullPath);
  });
}
