import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { supabaseConfig } from './supabaseServer.mjs';
import { runCcAction } from './ccApi.mjs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const META_FETCH_TIMEOUT_MS = 15000;

let serverClient = null;
function getServerSupabase() {
  if (!serverClient) {
    const { url, key } = supabaseConfig();
    serverClient = createClient(url, key, {
      auth: { persistSession: false },
    });
  }
  return serverClient;
}

function getAuthSupabase() {
  const { url } = supabaseConfig();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!anonKey) {
    throw new Error('Server requires SUPABASE_ANON_KEY or VITE_SUPABASE_ANON_KEY in .env.');
  }
  return createClient(url, anonKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}

function getMetaEnv() {
  const appId = (process.env.META_APP_ID || '2427805791308019').trim();
  const appSecret = (process.env.META_APP_SECRET || '').trim();
  const redirectUri = (process.env.META_REDIRECT_URI || '').trim();
  const graphApiVersion = (process.env.META_GRAPH_API_VERSION || 'v27.0').trim();
  const encryptionKey = (process.env.META_TOKEN_ENCRYPTION_KEY || '').trim();
  const webhookSharedSecret = (process.env.META_WEBHOOK_SHARED_SECRET || '').trim();
  const appBaseUrl = (process.env.APP_BASE_URL || 'http://localhost:5173').trim().replace(/\/+$/, '');
  return { appId, appSecret, redirectUri, graphApiVersion, encryptionKey, webhookSharedSecret, appBaseUrl };
}

function deriveAesKey(secret) {
  if (!secret) {
    throw new Error('META_TOKEN_ENCRYPTION_KEY is not configured on the server.');
  }
  return crypto.createHash('sha256').update(secret, 'utf8').digest();
}

export function encryptToken(plaintext, secret) {
  const key = deriveAesKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptToken(ciphertext, secret) {
  const key = deriveAesKey(secret);
  const parts = String(ciphertext || '').split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted token format.');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(tagB64, 'base64');
  const encrypted = Buffer.from(dataB64, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader('Location', location);
  res.end();
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body;
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

export async function requireAuthenticatedOrgMember(req, supabase, organisationId) {
  const authHeader = (req.headers?.authorization || '').toString();
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    const err = new Error('Authentication required.');
    err.statusCode = 401;
    throw err;
  }

  const { data: userData, error: authErr } = await supabase.auth.getUser(token);
  if (authErr || !userData?.user?.id) {
    const err = new Error('Invalid or expired authentication token.');
    err.statusCode = 401;
    throw err;
  }

  const user = userData.user;
  await verifyOrganisationExists(supabase, organisationId);

  const { data: member, error: memErr } = await supabase
    .from('cc_organisation_members')
    .select('id, user_id, organisation_id, role, is_active')
    .eq('organisation_id', organisationId)
    .eq('user_id', user.id)
    .eq('is_active', true)
    .maybeSingle();

  if (memErr || !member) {
    const err = new Error('You do not have active membership in this organisation.');
    err.statusCode = 403;
    throw err;
  }

  return { user, member };
}

async function verifyOrganisationExists(supabase, organisationId) {
  if (!organisationId || !UUID_RE.test(organisationId)) {
    const err = new Error('Valid organisationId is required.');
    err.statusCode = 400;
    throw err;
  }
  const { data, error } = await supabase
    .from('cc_organisations')
    .select('id')
    .eq('id', organisationId)
    .maybeSingle();

  if (error || !data) {
    const err = new Error('Selected organisation was not found.');
    err.statusCode = 404;
    throw err;
  }
  return data;
}

async function fetchMetaGraph(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), META_FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.error) {
      const msg = data?.error?.message || `Meta Graph API error (${response.status})`;
      const err = new Error(msg);
      err.statusCode = response.status >= 400 && response.status < 500 ? response.status : 502;
      err.metaCode = data?.error?.code;
      err.metaSubcode = data?.error?.error_subcode;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAllMetaPages(userAccessToken, env) {
  const pages = [];
  let nextUrl = `https://graph.facebook.com/${env.graphApiVersion}/me/accounts?fields=id,name,access_token,tasks`;
  let pageIndex = 0;

  while (nextUrl) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), META_FETCH_TIMEOUT_MS);
    let status = 0;
    let data = {};
    try {
      const response = await fetch(nextUrl, {
        headers: { Authorization: `Bearer ${userAccessToken}` },
        signal: controller.signal,
      });
      status = response.status;
      data = await response.json().catch(() => ({}));
      const sanitizedData = {
        ...data,
        data: Array.isArray(data?.data)
          ? data.data.map(({ access_token: _tok, ...rest }) => rest)
          : data?.data,
      };
      console.info(`[meta/me/accounts] page=${pageIndex} status=${status} response=`, JSON.stringify(sanitizedData));
      if (!response.ok || data?.error) {
        const msg = data?.error?.message || `Meta Graph API error (${status})`;
        const err = new Error(msg);
        err.statusCode = status >= 400 && status < 500 ? status : 502;
        err.metaCode = data?.error?.code;
        err.metaSubcode = data?.error?.error_subcode;
        throw err;
      }
    } finally {
      clearTimeout(timer);
    }

    if (Array.isArray(data?.data)) {
      pages.push(...data.data);
    }
    nextUrl = data?.paging?.next || null;
    pageIndex += 1;
  }

  let debugData = null;
  if (env.appId && env.appSecret) {
    try {
      const debugUrl = new URL(`https://graph.facebook.com/${env.graphApiVersion}/debug_token`);
      debugUrl.searchParams.set('input_token', userAccessToken);
      debugUrl.searchParams.set('access_token', `${env.appId}|${env.appSecret}`);
      const dbg = await fetchMetaGraph(debugUrl.toString());
      debugData = dbg?.data || null;
      console.info(
        '[meta/debug_token]',
        JSON.stringify({
          scopes: debugData?.scopes || [],
          granular_scopes: debugData?.granular_scopes || [],
        })
      );
    } catch (dbgErr) {
      console.warn('[meta/debug_token] failed:', dbgErr?.message || dbgErr);
    }
  }

  if (pages.length === 0 && Array.isArray(debugData?.granular_scopes)) {
    const targetIds = Array.from(
      new Set(
        debugData.granular_scopes
          .flatMap((gs) => (Array.isArray(gs?.target_ids) ? gs.target_ids : []))
          .map((id) => String(id).trim())
          .filter(Boolean)
      )
    );
    for (const targetId of targetIds) {
      try {
        const pageUrl = `https://graph.facebook.com/${env.graphApiVersion}/${encodeURIComponent(targetId)}?fields=id,name,access_token`;
        const pageObj = await fetchMetaGraph(pageUrl, {
          headers: { Authorization: `Bearer ${userAccessToken}` },
        });
        if (pageObj?.id) {
          pages.push(pageObj);
        }
      } catch (pageErr) {
        console.warn(`[meta/granular_scopes] Failed to fetch page ${targetId}:`, pageErr?.message || pageErr);
      }
    }
  }

  return pages;
}

export async function handleMetaRequest(req, res, pathOverride = null) {
  const url = new URL(req.url || '/', 'http://localhost');
  const path = pathOverride || url.pathname;
  const method = (req.method || 'GET').toUpperCase();
  const supabase = getServerSupabase();
  const env = getMetaEnv();

  try {
    // 1. GET /api/meta/config
    if (path === '/api/meta/config' && method === 'GET') {
      return sendJson(res, 200, {
        success: true,
        appId: env.appId,
        graphApiVersion: env.graphApiVersion,
        configured: Boolean(env.appId && env.appSecret && env.redirectUri && env.encryptionKey),
      });
    }

    // 1b. POST /api/meta/auth/login (temporary Supabase Auth sign-in for Meta App Review)
    if (path === '/api/meta/auth/login' && method === 'POST') {
      const body = await readJsonBody(req);
      const email = String(body?.email || '').trim();
      const password = String(body?.password || '');
      if (!email || !password) {
        return sendJson(res, 400, { success: false, error: 'Email and password are required.' });
      }
      const authClient = getAuthSupabase();
      const { data, error: signInErr } = await authClient.auth.signInWithPassword({ email, password });
      if (signInErr || !data?.session?.access_token) {
        return sendJson(res, 401, {
          success: false,
          error: signInErr?.message || 'Invalid email or password.',
        });
      }
      return sendJson(res, 200, {
        success: true,
        access_token: data.session.access_token,
        user: { id: data.user?.id || null, email: data.user?.email || email },
      });
    }

    // 2. GET /api/meta/oauth/start
    if (path === '/api/meta/oauth/start' && method === 'GET') {
      const organisationId = url.searchParams.get('organisationId') || '';
      const { user } = await requireAuthenticatedOrgMember(req, supabase, organisationId);

      if (!env.appId || !env.appSecret || !env.redirectUri || !env.encryptionKey) {
        return sendJson(res, 500, {
          success: false,
          error: 'Meta OAuth is not fully configured on the server.',
        });
      }

      const state = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + OAUTH_STATE_TTL_MS).toISOString();

      const { error: stateErr } = await supabase.from('cc_meta_oauth_states').insert({
        state,
        user_id: user.id,
        organisation_id: organisationId,
        expires_at: expiresAt,
      });
      if (stateErr) {
        console.error('[meta/oauth/start] Failed to insert OAuth state:', {
          code: stateErr.code,
          message: stateErr.message,
          details: stateErr.details,
          hint: stateErr.hint,
        });
        throw new Error('Failed to initialize OAuth state.');
      }

      const authUrl = new URL(`https://www.facebook.com/${env.graphApiVersion}/dialog/oauth`);
      authUrl.searchParams.set('client_id', env.appId);
      authUrl.searchParams.set('redirect_uri', env.redirectUri);
      authUrl.searchParams.set('state', state);
      authUrl.searchParams.set('scope', 'pages_show_list,pages_manage_metadata,pages_messaging,business_management');
      authUrl.searchParams.set('response_type', 'code');

      return sendJson(res, 200, {
        success: true,
        authUrl: authUrl.toString(),
      });
    }

    // 3. GET /api/meta/oauth/callback
    if (path === '/api/meta/oauth/callback' && method === 'GET') {
      const oauthError = url.searchParams.get('error');
      const oauthErrorDesc = url.searchParams.get('error_description');
      if (oauthError) {
        return redirect(
          res,
          `${env.appBaseUrl}/?meta_oauth=error&message=${encodeURIComponent(oauthErrorDesc || oauthError)}`
        );
      }

      const code = url.searchParams.get('code') || '';
      const state = url.searchParams.get('state') || '';
      if (!code || !state) {
        return redirect(
          res,
          `${env.appBaseUrl}/?meta_oauth=error&message=${encodeURIComponent('Missing OAuth code or state.')}`
        );
      }

      const { data: stateRow, error: stateErr } = await supabase
        .from('cc_meta_oauth_states')
        .select('state, user_id, organisation_id, expires_at')
        .eq('state', state)
        .maybeSingle();

      if (stateErr || !stateRow || new Date(stateRow.expires_at).getTime() < Date.now()) {
        return redirect(
          res,
          `${env.appBaseUrl}/?meta_oauth=error&message=${encodeURIComponent('Invalid or expired OAuth state.')}`
        );
      }

      const tokenUrl = new URL(`https://graph.facebook.com/${env.graphApiVersion}/oauth/access_token`);
      tokenUrl.searchParams.set('client_id', env.appId);
      tokenUrl.searchParams.set('redirect_uri', env.redirectUri);
      tokenUrl.searchParams.set('client_secret', env.appSecret);
      tokenUrl.searchParams.set('code', code);

      const tokenData = await fetchMetaGraph(tokenUrl.toString());
      if (!tokenData?.access_token) {
        return redirect(
          res,
          `${env.appBaseUrl}/?meta_oauth=error&message=${encodeURIComponent('Meta did not return an access token.')}`
        );
      }

      const encryptedUserToken = encryptToken(tokenData.access_token, env.encryptionKey);
      const { error: updateErr } = await supabase
        .from('cc_meta_oauth_states')
        .update({ encrypted_user_access_token: encryptedUserToken })
        .eq('state', state);

      if (updateErr) {
        return redirect(
          res,
          `${env.appBaseUrl}/?meta_oauth=error&message=${encodeURIComponent('Failed to store OAuth session.')}`
        );
      }

      return redirect(
        res,
        `${env.appBaseUrl}/?meta_oauth=select_page&state=${encodeURIComponent(state)}&organisationId=${encodeURIComponent(stateRow.organisation_id)}`
      );
    }

    // 4. GET /api/meta/pages
    if (path === '/api/meta/pages' && method === 'GET') {
      const organisationId = url.searchParams.get('organisationId') || '';
      const state = url.searchParams.get('state') || '';
      const { user } = await requireAuthenticatedOrgMember(req, supabase, organisationId);

      if (!state) {
        return sendJson(res, 400, { success: false, error: 'OAuth state is required.' });
      }

      const { data: stateRow, error: stateErr } = await supabase
        .from('cc_meta_oauth_states')
        .select('state, user_id, organisation_id, encrypted_user_access_token, expires_at')
        .eq('state', state)
        .maybeSingle();

      if (
        stateErr ||
        !stateRow ||
        stateRow.organisation_id !== organisationId ||
        stateRow.user_id !== user.id ||
        new Date(stateRow.expires_at).getTime() < Date.now() ||
        !stateRow.encrypted_user_access_token
      ) {
        return sendJson(res, 400, { success: false, error: 'Invalid or expired OAuth session.' });
      }

      const userAccessToken = decryptToken(stateRow.encrypted_user_access_token, env.encryptionKey);
      const pages = await fetchAllMetaPages(userAccessToken, env);

      return sendJson(res, 200, {
        success: true,
        pages: pages.map((p) => ({
          id: String(p.id),
          name: String(p.name || 'Unnamed Page'),
          tasks: Array.isArray(p.tasks) ? p.tasks : [],
        })),
      });
    }

    // 5. POST /api/meta/connect-page
    if (path === '/api/meta/connect-page' && method === 'POST') {
      const body = await readJsonBody(req);
      const organisationId = body?.organisationId || '';
      const state = body?.state || '';
      const pageId = String(body?.pageId || '').trim();

      const { user } = await requireAuthenticatedOrgMember(req, supabase, organisationId);

      if (!state || !pageId) {
        return sendJson(res, 400, { success: false, error: 'state and pageId are required.' });
      }

      const { data: stateRow, error: stateErr } = await supabase
        .from('cc_meta_oauth_states')
        .select('state, user_id, organisation_id, encrypted_user_access_token, expires_at')
        .eq('state', state)
        .maybeSingle();

      if (
        stateErr ||
        !stateRow ||
        stateRow.organisation_id !== organisationId ||
        stateRow.user_id !== user.id ||
        new Date(stateRow.expires_at).getTime() < Date.now() ||
        !stateRow.encrypted_user_access_token
      ) {
        return sendJson(res, 400, { success: false, error: 'Invalid or expired OAuth session.' });
      }

      const userAccessToken = decryptToken(stateRow.encrypted_user_access_token, env.encryptionKey);
      const allPages = await fetchAllMetaPages(userAccessToken, env);

      const matchedPage = allPages.find((p) => String(p.id) === pageId);
      if (!matchedPage || !matchedPage.access_token) {
        return sendJson(res, 403, {
          success: false,
          error: 'Selected Facebook Page does not belong to the authorised user.',
        });
      }

      // Ensure this Facebook Page is not already connected to a different organisation
      const { data: existingPageConn } = await supabase
        .from('cc_meta_connections')
        .select('organisation_id')
        .eq('page_id', String(matchedPage.id))
        .maybeSingle();

      if (existingPageConn && existingPageConn.organisation_id !== organisationId) {
        return sendJson(res, 409, {
          success: false,
          error: 'This Facebook Page is already connected to another organisation.',
        });
      }

      const encryptedPageToken = encryptToken(matchedPage.access_token, env.encryptionKey);
      const now = new Date().toISOString();
      const safeSelect =
        'id, organisation_id, page_id, page_name, connection_status, webhook_subscribed, webhook_subscribed_at, webhook_subscription_error, last_connected_at, connected_by, created_at, updated_at';

      const { data: saved, error: saveErr } = await supabase
        .from('cc_meta_connections')
        .upsert(
          {
            organisation_id: organisationId,
            page_id: String(matchedPage.id),
            page_name: String(matchedPage.name || 'Facebook Page'),
            encrypted_page_access_token: encryptedPageToken,
            connection_status: 'pending_subscription',
            webhook_subscribed: false,
            webhook_subscription_error: null,
            granted_scopes: ['pages_show_list', 'pages_manage_metadata', 'pages_messaging'],
            connected_by: user.id,
            updated_at: now,
          },
          { onConflict: 'organisation_id' }
        )
        .select(safeSelect)
        .single();

      if (saveErr) {
        throw new Error('Failed to save Facebook Page connection.');
      }

      await supabase.from('cc_meta_oauth_states').delete().eq('state', state);

      // Subscribe the Page to the Meta App webhooks
      const subUrl = new URL(`https://graph.facebook.com/${env.graphApiVersion}/${encodeURIComponent(String(matchedPage.id))}/subscribed_apps`);
      subUrl.searchParams.set('subscribed_fields', 'messages,messaging_postbacks,message_reads,message_deliveries');

      try {
        const subRes = await fetchMetaGraph(subUrl.toString(), {
          method: 'POST',
          headers: { Authorization: `Bearer ${matchedPage.access_token}` },
        });
        if (!subRes?.success) {
          throw new Error('Meta did not confirm webhook subscription.');
        }

        const subNow = new Date().toISOString();
        const { data: connectedConn } = await supabase
          .from('cc_meta_connections')
          .update({
            connection_status: 'connected',
            webhook_subscribed: true,
            webhook_subscribed_at: subNow,
            webhook_subscription_error: null,
            last_connected_at: subNow,
            updated_at: subNow,
          })
          .eq('organisation_id', organisationId)
          .select(safeSelect)
          .single();

        return sendJson(res, 200, { success: true, connection: connectedConn || saved });
      } catch (subErr) {
        const errMsg = subErr?.message || 'Failed to subscribe Page to webhooks.';
        const isAuthErr = subErr?.metaCode === 190;
        const { data: failedConn } = await supabase
          .from('cc_meta_connections')
          .update({
            connection_status: isAuthErr ? 'reauth_required' : 'error',
            webhook_subscribed: false,
            webhook_subscription_error: errMsg,
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .select(safeSelect)
          .single();

        return sendJson(res, 502, {
          success: false,
          error: `Page saved, but webhook subscription failed: ${errMsg}`,
          connection: failedConn || saved,
        });
      }
    }

    // 5b. POST /api/meta/subscribe-webhook (retry or trigger webhook subscription)
    if (path === '/api/meta/subscribe-webhook' && method === 'POST') {
      const body = await readJsonBody(req);
      const organisationId = body?.organisationId || '';
      const { user } = await requireAuthenticatedOrgMember(req, supabase, organisationId);

      const safeSelect =
        'id, organisation_id, page_id, page_name, connection_status, webhook_subscribed, webhook_subscribed_at, webhook_subscription_error, last_connected_at, connected_by, created_at, updated_at';

      const { data: conn, error: connErr } = await supabase
        .from('cc_meta_connections')
        .select(`${safeSelect}, encrypted_page_access_token`)
        .eq('organisation_id', organisationId)
        .maybeSingle();

      if (connErr || !conn) {
        return sendJson(res, 404, { success: false, error: 'No Facebook Page connection found for this organisation.' });
      }

      const pageToken = decryptToken(conn.encrypted_page_access_token, env.encryptionKey);
      const subUrl = new URL(`https://graph.facebook.com/${env.graphApiVersion}/${encodeURIComponent(conn.page_id)}/subscribed_apps`);
      subUrl.searchParams.set('subscribed_fields', 'messages,messaging_postbacks,message_reads,message_deliveries');

      try {
        const subRes = await fetchMetaGraph(subUrl.toString(), {
          method: 'POST',
          headers: { Authorization: `Bearer ${pageToken}` },
        });
        if (!subRes?.success) {
          throw new Error('Meta did not confirm webhook subscription.');
        }

        const now = new Date().toISOString();
        const { data: updated } = await supabase
          .from('cc_meta_connections')
          .update({
            connection_status: 'connected',
            webhook_subscribed: true,
            webhook_subscribed_at: now,
            webhook_subscription_error: null,
            last_connected_at: now,
            updated_at: now,
          })
          .eq('organisation_id', organisationId)
          .select(safeSelect)
          .single();

        return sendJson(res, 200, { success: true, connection: updated });
      } catch (subErr) {
        const errMsg = subErr?.message || 'Webhook subscription failed.';
        const isAuthErr = subErr?.metaCode === 190;
        const { data: updated } = await supabase
          .from('cc_meta_connections')
          .update({
            connection_status: isAuthErr ? 'reauth_required' : 'error',
            webhook_subscribed: false,
            webhook_subscription_error: errMsg,
            updated_at: new Date().toISOString(),
          })
          .eq('organisation_id', organisationId)
          .select(safeSelect)
          .single();

        return sendJson(res, 502, { success: false, error: errMsg, connection: updated });
      }
    }

    // 5c. GET /api/meta/subscription-status (check live Meta Graph API subscription)
    if (path === '/api/meta/subscription-status' && method === 'GET') {
      const organisationId = url.searchParams.get('organisationId') || '';
      const { user } = await requireAuthenticatedOrgMember(req, supabase, organisationId);

      const safeSelect =
        'id, organisation_id, page_id, page_name, connection_status, webhook_subscribed, webhook_subscribed_at, webhook_subscription_error, last_connected_at, connected_by, created_at, updated_at';

      const { data: conn, error: connErr } = await supabase
        .from('cc_meta_connections')
        .select(`${safeSelect}, encrypted_page_access_token`)
        .eq('organisation_id', organisationId)
        .maybeSingle();

      if (connErr || !conn) {
        return sendJson(res, 404, { success: false, error: 'No Facebook Page connection found.' });
      }

      const pageToken = decryptToken(conn.encrypted_page_access_token, env.encryptionKey);
      const checkUrl = `https://graph.facebook.com/${env.graphApiVersion}/${encodeURIComponent(conn.page_id)}/subscribed_apps`;

      try {
        const data = await fetchMetaGraph(checkUrl, {
          headers: { Authorization: `Bearer ${pageToken}` },
        });
        const apps = Array.isArray(data?.data) ? data.data : [];
        const isSubscribed = apps.length > 0;
        const now = new Date().toISOString();

        const { data: updated } = await supabase
          .from('cc_meta_connections')
          .update({
            webhook_subscribed: isSubscribed,
            connection_status: isSubscribed ? 'connected' : 'error',
            webhook_subscription_error: isSubscribed ? null : 'Page is not subscribed to the Meta app.',
            updated_at: now,
          })
          .eq('organisation_id', organisationId)
          .select(safeSelect)
          .single();

        return sendJson(res, 200, {
          success: true,
          subscribed: isSubscribed,
          apps,
          connection: updated,
        });
      } catch (err) {
        if (err?.metaCode === 190) {
          await supabase
            .from('cc_meta_connections')
            .update({
              connection_status: 'reauth_required',
              webhook_subscription_error: 'Page access token expired or revoked. Please reconnect Facebook.',
              updated_at: new Date().toISOString(),
            })
            .eq('organisation_id', organisationId);
        }
        return sendJson(res, err?.statusCode || 502, {
          success: false,
          error: err?.message || 'Failed to check webhook subscription status.',
        });
      }
    }

    // 6. GET /api/meta/connection-status
    if (path === '/api/meta/connection-status' && method === 'GET') {
      const organisationId = url.searchParams.get('organisationId') || '';
      const { user } = await requireAuthenticatedOrgMember(req, supabase, organisationId);

      const { data: conn, error } = await supabase
        .from('cc_meta_connections')
        .select('id, organisation_id, page_id, page_name, connection_status, webhook_subscribed, webhook_subscribed_at, webhook_subscription_error, last_connected_at, connected_by, created_at, updated_at')
        .eq('organisation_id', organisationId)
        .maybeSingle();

      if (error) {
        throw new Error('Failed to fetch Meta connection status.');
      }

      return sendJson(res, 200, {
        success: true,
        connected: Boolean(conn && conn.connection_status === 'connected'),
        connection: conn || null,
      });
    }

    // 7. DELETE /api/meta/disconnect
    if (path === '/api/meta/disconnect' && method === 'DELETE') {
      const organisationId = url.searchParams.get('organisationId') || '';
      const { user } = await requireAuthenticatedOrgMember(req, supabase, organisationId);

      const { error } = await supabase
        .from('cc_meta_connections')
        .delete()
        .eq('organisation_id', organisationId);

      if (error) {
        throw new Error('Failed to disconnect Facebook Page.');
      }

      return sendJson(res, 200, { success: true });
    }

    // 8. POST /api/integrations/meta/messenger/events (n8n inbound webhook ingestion)
    if (path === '/api/integrations/meta/messenger/events' && method === 'POST') {
      const providedSecret =
        (req.headers['x-meta-webhook-secret'] || '').toString().trim() ||
        (req.headers['authorization'] || '').toString().replace(/^Bearer\s+/i, '').trim();

      if (!env.webhookSharedSecret || providedSecret !== env.webhookSharedSecret) {
        return sendJson(res, 401, { success: false, error: 'Unauthorized webhook request.' });
      }

      const body = await readJsonBody(req);
      const pageId = String(body?.page_id || '').trim();
      const psid = String(body?.psid || '').trim();
      const eventType = String(body?.event_type || '').trim();
      const messageId = body?.message_id ? String(body.message_id).trim() : null;
      const messageText = body?.message_text != null ? String(body.message_text) : '';
      const rawAttachments = Array.isArray(body?.attachments) ? body.attachments : [];
      const eventTimestamp = body?.timestamp ? new Date(body.timestamp).toISOString() : new Date().toISOString();

      if (!pageId || !psid || !eventType) {
        return sendJson(res, 400, {
          success: false,
          error: 'page_id, psid, and event_type are required.',
        });
      }

      if (!['messages', 'messaging_postbacks', 'message_reads', 'message_deliveries'].includes(eventType)) {
        return sendJson(res, 400, {
          success: false,
          error: 'Unsupported event_type.',
        });
      }

      // Resolve organisation via connected Facebook Page
      const { data: conn, error: connErr } = await supabase
        .from('cc_meta_connections')
        .select('id, organisation_id, page_id, page_name, connection_status')
        .eq('page_id', pageId)
        .maybeSingle();

      if (connErr || !conn || conn.connection_status !== 'connected') {
        return sendJson(res, 404, {
          success: false,
          error: 'No active Facebook Page connection found for this page_id.',
        });
      }

      const organisationId = conn.organisation_id;

      // Deduplicate by provider_message_id for message/postback events
      if (messageId && (eventType === 'messages' || eventType === 'messaging_postbacks')) {
        const { data: existingMsg } = await supabase
          .from('cc_ticket_messages')
          .select('id, ticket_id')
          .eq('organisation_id', organisationId)
          .eq('channel', 'messenger')
          .eq('provider_message_id', messageId)
          .maybeSingle();

        if (existingMsg) {
          return sendJson(res, 200, {
            success: true,
            deduplicated: true,
            ticket_id: existingMsg.ticket_id,
            message_id: existingMsg.id,
          });
        }
      }

      // Resolve or create customer by (organisation_id, messenger_psid)
      let { data: customer } = await supabase
        .from('cc_customers')
        .select('id, customer_name, messenger_psid')
        .eq('organisation_id', organisationId)
        .eq('messenger_psid', psid)
        .maybeSingle();

      if (!customer) {
        const { data: createdCustomer, error: custErr } = await supabase
          .from('cc_customers')
          .insert({
            organisation_id: organisationId,
            customer_name: `Messenger User (${psid.slice(-6)})`,
            messenger_psid: psid,
            preferred_channel: 'messenger',
            status: 'active',
          })
          .select('id, customer_name, messenger_psid')
          .single();

        if (custErr || !createdCustomer) {
          throw new Error(custErr?.message || 'Failed to create Messenger customer.');
        }
        customer = createdCustomer;
      }

      // Find an active Messenger ticket for this customer, or create one via ccApi
      const { data: existingTicket } = await supabase
        .from('cc_tickets')
        .select('id, ticket_number, status')
        .eq('organisation_id', organisationId)
        .eq('customer_id', customer.id)
        .eq('source_channel', 'messenger')
        .not('status', 'in', '("closed","cancelled","resolved")')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      let ticketId = existingTicket?.id || null;

      if ((eventType === 'messages' || eventType === 'messaging_postbacks') && !ticketId) {
        const subjectText = messageText.trim()
          ? messageText.trim().slice(0, 80)
          : 'Facebook Messenger inquiry';
        const created = await runCcAction({
          action: 'createTicket',
          organisationId,
          input: {
            customerId: customer.id,
            subject: subjectText,
            description: messageText.trim() || 'Inbound Facebook Messenger message',
            sourceChannel: 'messenger',
            priority: 'medium',
          },
        });
        ticketId = created?.data?.id || null;
      }

      if (!ticketId) {
        return sendJson(res, 200, {
          success: true,
          ignored: true,
          reason: 'No active ticket found for delivery/read receipt.',
        });
      }

      // Sanitize attachments (never treat URLs as trusted executable content)
      const sanitizedAttachments = rawAttachments.map((att) => ({
        type: String(att?.type || 'file'),
        url: typeof att?.url === 'string' ? att.url : typeof att?.payload?.url === 'string' ? att.payload.url : null,
      }));

      let savedMessage = null;
      if (eventType === 'messages' || eventType === 'messaging_postbacks') {
        const { data: msgRow, error: msgErr } = await supabase
          .from('cc_ticket_messages')
          .insert({
            organisation_id: organisationId,
            ticket_id: ticketId,
            channel: 'messenger',
            direction: 'inbound',
            sender_type: 'customer',
            message_body: messageText || (sanitizedAttachments.length > 0 ? '[Attachment]' : '[Postback]'),
            message_type: 'reply',
            delivery_status: 'delivered',
            provider_message_id: messageId,
            attachments: sanitizedAttachments,
            metadata: {
              page_id: pageId,
              psid,
              event_type: eventType,
              timestamp: eventTimestamp,
            },
          })
          .select('*')
          .single();

        if (msgErr) {
          throw new Error(msgErr.message);
        }
        savedMessage = msgRow;
      }

      await supabase.from('cc_ticket_events').insert({
        organisation_id: organisationId,
        ticket_id: ticketId,
        event_type: `messenger_${eventType}`,
        new_value: messageId || eventType,
        description: `Inbound Messenger ${eventType} from PSID ${psid}`,
      });

      return sendJson(res, 200, {
        success: true,
        organisation_id: organisationId,
        ticket_id: ticketId,
        message_id: savedMessage?.id || null,
      });
    }

    // 9. POST /api/meta/messenger/reply (agent-authorized outbound reply)
    if (path === '/api/meta/messenger/reply' && method === 'POST') {
      const body = await readJsonBody(req);
      const organisationId = body?.organisationId || '';
      const ticketId = String(body?.ticketId || '').trim();
      const messageBody = String(body?.messageBody || '').trim();

      const { user } = await requireAuthenticatedOrgMember(req, supabase, organisationId);

      if (!ticketId || !UUID_RE.test(ticketId) || !messageBody) {
        return sendJson(res, 400, {
          success: false,
          error: 'Valid ticketId and non-empty messageBody are required.',
        });
      }

      const { data: ticket, error: ticketErr } = await supabase
        .from('cc_tickets')
        .select('id, organisation_id, customer_id, source_channel, customer:cc_customers(id, messenger_psid)')
        .eq('id', ticketId)
        .eq('organisation_id', organisationId)
        .maybeSingle();

      if (ticketErr || !ticket) {
        return sendJson(res, 404, { success: false, error: 'Ticket not found for this organisation.' });
      }

      const psid = ticket?.customer?.messenger_psid;
      if (!psid) {
        return sendJson(res, 400, {
          success: false,
          error: 'Customer does not have a linked Facebook Messenger PSID.',
        });
      }

      const { data: conn, error: connErr } = await supabase
        .from('cc_meta_connections')
        .select('id, page_id, page_name, connection_status, encrypted_page_access_token')
        .eq('organisation_id', organisationId)
        .maybeSingle();

      if (connErr || !conn || conn.connection_status !== 'connected') {
        return sendJson(res, 400, {
          success: false,
          error: 'Facebook Page is not connected for this organisation.',
        });
      }

      const pageToken = decryptToken(conn.encrypted_page_access_token, env.encryptionKey);
      const sendUrl = `https://graph.facebook.com/${env.graphApiVersion}/${encodeURIComponent(conn.page_id)}/messages`;

      try {
        const graphRes = await fetchMetaGraph(sendUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${pageToken}`,
          },
          body: JSON.stringify({
            recipient: { id: psid },
            messaging_type: 'RESPONSE',
            message: { text: messageBody },
          }),
        });

        const { data: savedMsg, error: msgErr } = await supabase
          .from('cc_ticket_messages')
          .insert({
            organisation_id: organisationId,
            ticket_id: ticketId,
            channel: 'messenger',
            direction: 'outbound',
            sender_type: 'agent',
            message_body: messageBody,
            message_type: 'reply',
            delivery_status: 'sent',
            provider_message_id: graphRes?.message_id || null,
            attachments: [],
            metadata: {
              page_id: conn.page_id,
              psid,
            },
          })
          .select('*')
          .single();

        if (msgErr) {
          throw new Error(msgErr.message);
        }

        await supabase.from('cc_ticket_events').insert({
          organisation_id: organisationId,
          ticket_id: ticketId,
          event_type: 'agent_reply_added',
          new_value: messageBody.slice(0, 120),
          description: 'Outbound Facebook Messenger reply sent by agent',
        });

        return sendJson(res, 200, { success: true, data: savedMsg });
      } catch (err) {
        if (err?.metaCode === 190) {
          await supabase
            .from('cc_meta_connections')
            .update({
              connection_status: 'reauth_required',
              webhook_subscription_error: 'Page access token expired or revoked. Please reconnect Facebook.',
              updated_at: new Date().toISOString(),
            })
            .eq('organisation_id', organisationId);
        }
        return sendJson(res, err?.statusCode || 502, {
          success: false,
          error: err?.message || 'Failed to send Messenger reply.',
        });
      }
    }

    return sendJson(res, 404, { success: false, error: 'Meta endpoint not found.' });
  } catch (err) {
    return sendJson(res, err?.statusCode || 500, {
      success: false,
      error: err?.message || 'Internal server error',
    });
  }
}

export function attachMetaMiddleware(server) {
  server.middlewares.use('/api/meta', (req, res) => {
    const subUrl = req.url || '/';
    const fullPath = `/api/meta${subUrl.split('?')[0]}`.replace(/\/+$/, '') || '/api/meta';
    req.url = `/api/meta${subUrl}`;
    handleMetaRequest(req, res, fullPath);
  });
  server.middlewares.use('/api/integrations/meta', (req, res) => {
    const subUrl = req.url || '/';
    const fullPath = `/api/integrations/meta${subUrl.split('?')[0]}`.replace(/\/+$/, '') || '/api/integrations/meta';
    req.url = `/api/integrations/meta${subUrl}`;
    handleMetaRequest(req, res, fullPath);
  });
}
