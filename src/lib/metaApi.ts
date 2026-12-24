export interface MetaPageOption {
  id: string;
  name: string;
  tasks?: string[];
}

export interface MetaConnectionInfo {
  id: string;
  organisation_id: string;
  page_id: string;
  page_name: string;
  connection_status: 'connected' | 'disconnected' | 'error' | 'reauth_required' | 'pending_subscription';
  webhook_subscribed?: boolean;
  webhook_subscribed_at?: string | null;
  webhook_subscription_error?: string | null;
  last_connected_at?: string | null;
  connected_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface MetaConnectionStatusResponse {
  success: boolean;
  connected: boolean;
  connection: MetaConnectionInfo | null;
}

const META_REVIEW_TOKEN_KEY = 'sb-meta-review-auth-token';

export function getSupabaseAccessToken(): string | null {
  try {
    const direct = localStorage.getItem(META_REVIEW_TOKEN_KEY);
    if (direct) return direct;
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('sb-') && key.endsWith('-auth-token')) {
        const raw = localStorage.getItem(key);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (parsed?.access_token) return String(parsed.access_token);
        if (parsed?.currentSession?.access_token) return String(parsed.currentSession.access_token);
      }
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

export function clearSupabaseAccessToken(): void {
  try {
    localStorage.removeItem(META_REVIEW_TOKEN_KEY);
  } catch {
    // Ignore
  }
}

export async function loginMetaReviewUser(email: string, password: string): Promise<void> {
  const res = await fetch('/api/meta/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success || !json?.access_token) {
    throw new Error(json?.error || `Login failed (${res.status}).`);
  }
  localStorage.setItem(META_REVIEW_TOKEN_KEY, json.access_token);
}

async function requestMeta<T>(url: string, init: RequestInit = {}): Promise<T> {
  const accessToken = getSupabaseAccessToken();
  const authHeader: Record<string, string> = accessToken
    ? { Authorization: `Bearer ${accessToken}` }
    : {};

  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...authHeader,
      ...(init.headers || {}),
    },
  });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.success) {
    throw new Error(json?.error || `Request failed (${res.status}).`);
  }
  return json as T;
}

export async function startMetaOAuth(organisationId: string): Promise<string> {
  const res = await requestMeta<{ success: true; authUrl: string }>(
    `/api/meta/oauth/start?organisationId=${encodeURIComponent(organisationId)}`
  );
  return res.authUrl;
}

export async function fetchMetaPages(
  organisationId: string,
  state: string
): Promise<MetaPageOption[]> {
  const res = await requestMeta<{ success: true; pages: MetaPageOption[] }>(
    `/api/meta/pages?organisationId=${encodeURIComponent(organisationId)}&state=${encodeURIComponent(state)}`
  );
  return res.pages || [];
}

export async function connectMetaPage(
  organisationId: string,
  state: string,
  pageId: string
): Promise<MetaConnectionInfo> {
  const res = await requestMeta<{ success: true; connection: MetaConnectionInfo }>(
    '/api/meta/connect-page',
    {
      method: 'POST',
      body: JSON.stringify({ organisationId, state, pageId }),
    }
  );
  return res.connection;
}

export async function fetchMetaConnectionStatus(
  organisationId: string
): Promise<MetaConnectionStatusResponse> {
  return requestMeta<MetaConnectionStatusResponse>(
    `/api/meta/connection-status?organisationId=${encodeURIComponent(organisationId)}`
  );
}

export async function disconnectMetaPage(organisationId: string): Promise<void> {
  await requestMeta<{ success: true }>(
    `/api/meta/disconnect?organisationId=${encodeURIComponent(organisationId)}`,
    { method: 'DELETE' }
  );
}

export async function subscribeMetaWebhook(organisationId: string): Promise<MetaConnectionInfo> {
  const res = await requestMeta<{ success: true; connection: MetaConnectionInfo }>(
    '/api/meta/subscribe-webhook',
    {
      method: 'POST',
      body: JSON.stringify({ organisationId }),
    }
  );
  return res.connection;
}

export async function checkMetaSubscriptionStatus(
  organisationId: string
): Promise<{ subscribed: boolean; connection: MetaConnectionInfo | null }> {
  return requestMeta<{ success: true; subscribed: boolean; connection: MetaConnectionInfo | null }>(
    `/api/meta/subscription-status?organisationId=${encodeURIComponent(organisationId)}`
  );
}

export async function sendMessengerReply(
  organisationId: string,
  ticketId: string,
  messageBody: string
): Promise<any> {
  const res = await requestMeta<{ success: true; data: any }>('/api/meta/messenger/reply', {
    method: 'POST',
    body: JSON.stringify({ organisationId, ticketId, messageBody }),
  });
  return res.data;
}
