import { getSupabaseAccessToken } from './metaApi';

export type IgAccountStatus = 'connected' | 'reauth_required' | 'disconnected';

export interface IgAccountInfo {
  username: string;
  status: IgAccountStatus;
  token_expires_at: string | null;
  last_error: string | null;
}

export interface IgStatusResponse {
  success: boolean;
  role: string;
  account: IgAccountInfo | null;
}

export interface IgConversation {
  id: string;
  org_id: string;
  participant_name?: string | null;
  participant_username?: string | null;
  last_message_text?: string | null;
  last_message_at?: string | null;
  window_expires_at?: string | null;
  unread_count?: number | null;
}

export interface IgAttachment {
  type?: string;
  url?: string;
}

export interface IgMessage {
  id: string;
  conversation_id: string;
  direction: 'inbound' | 'outbound';
  text?: string | null;
  attachments?: IgAttachment[] | null;
  unsent?: boolean;
  created_at: string;
}

export class IgApiError extends Error {
  code: string;
  statusCode: number;
  existingUsername?: string;
  newUsername?: string;

  constructor(
    message: string,
    code = 'unknown',
    statusCode = 500,
    extra?: { existingUsername?: string; newUsername?: string }
  ) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
    this.existingUsername = extra?.existingUsername;
    this.newUsername = extra?.newUsername;
  }
}

const PLAIN_ERROR_MESSAGES: Record<string, string> = {
  cancelled: 'Instagram connection was cancelled. Click "Connect Instagram" to try again.',
  invalid_state: 'This authorization link is invalid or expired. Start the connection again from Settings.',
  permission_missing: 'Required Instagram permissions were not granted. Reconnect and approve all requested permissions.',
  not_professional_account: 'A Business or Creator Instagram account is required. Switch your account type in Instagram and try again.',
  account_in_use: 'This Instagram account is already connected to another organisation. Disconnect it there first.',
  subscription_failed: 'Connected to Instagram, but webhook subscription failed. Please try connecting again.',
  reconnect_required: 'Your Instagram session has expired or been revoked. Click "Reconnect Instagram" to continue.',
  not_found: 'The requested conversation or message could not be found. Refresh the inbox and try again.',
  empty: 'Message cannot be empty. Type a message before sending.',
  too_long: 'Message exceeds the 1000-byte Instagram limit. Shorten your message and try again.',
  window_closed: 'The 24-hour messaging window is closed. Wait for the customer to message you again.',
  duplicate: 'This message was already sent. Refresh the thread to see it.',
  unknown: 'An unexpected error occurred. Please try again.',
  network: 'Network error. Check your connection and try again.',
  '401': 'Your session has expired. Please sign in again.',
  '403': 'You do not have permission to perform this action in this organisation.',
};

export function formatIgError(err: unknown): string {
  if (err instanceof IgApiError) {
    if (err.code === 'permission_missing' && err.message) {
      return `${err.message} Reconnect and approve all requested permissions.`;
    }
    if (err.code === 'unknown' && err.message) {
      return err.message;
    }
    return PLAIN_ERROR_MESSAGES[err.code] || err.message || PLAIN_ERROR_MESSAGES.unknown;
  }
  if (err instanceof Error) {
    return err.message || PLAIN_ERROR_MESSAGES.unknown;
  }
  return PLAIN_ERROR_MESSAGES.unknown;
}

async function igFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getSupabaseAccessToken();
  if (!token) {
    throw new IgApiError(PLAIN_ERROR_MESSAGES['401'], '401', 401);
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(options.headers || {}),
      },
    });
  } catch {
    throw new IgApiError(PLAIN_ERROR_MESSAGES.network, 'network', 0);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.success === false) {
    const code = data?.code || (res.status === 401 ? '401' : res.status === 403 ? '403' : 'unknown');
    throw new IgApiError(
      data?.error || PLAIN_ERROR_MESSAGES[code] || PLAIN_ERROR_MESSAGES.unknown,
      code,
      res.status,
      {
        existingUsername: data?.existingUsername,
        newUsername: data?.newUsername,
      }
    );
  }

  return data as T;
}

export async function fetchIgStatus(orgId: string): Promise<IgStatusResponse> {
  return igFetch<IgStatusResponse>(`/api/ig/status?orgId=${encodeURIComponent(orgId)}`);
}

export async function startIgConnect(orgId: string): Promise<{ authorizeUrl: string }> {
  return igFetch<{ authorizeUrl: string }>('/api/ig/connect/start', {
    method: 'POST',
    body: JSON.stringify({ orgId }),
  });
}

export async function completeIgConnect(
  code: string,
  state: string,
  replaceExisting = false
): Promise<{ success: boolean; account: IgAccountInfo }> {
  return igFetch<{ success: boolean; account: IgAccountInfo }>('/api/ig/connect/complete', {
    method: 'POST',
    body: JSON.stringify({ code, state, replaceExisting }),
  });
}

export async function disconnectIg(orgId: string): Promise<{ success: boolean }> {
  return igFetch<{ success: boolean }>('/api/ig/disconnect', {
    method: 'POST',
    body: JSON.stringify({ orgId }),
  });
}

export async function listIgConversations(
  orgId: string,
  cursor?: string | null
): Promise<{ conversations: IgConversation[]; nextCursor: string | null }> {
  const params = new URLSearchParams({ orgId });
  if (cursor) params.set('cursor', cursor);
  return igFetch<{ conversations: IgConversation[]; nextCursor: string | null }>(
    `/api/ig/conversations?${params.toString()}`
  );
}

export async function listIgMessages(
  orgId: string,
  conversationId: string,
  cursor?: string | null
): Promise<{ messages: IgMessage[]; nextCursor: string | null }> {
  const params = new URLSearchParams({ orgId, conversationId });
  if (cursor) params.set('cursor', cursor);
  return igFetch<{ messages: IgMessage[]; nextCursor: string | null }>(
    `/api/ig/messages?${params.toString()}`
  );
}

export async function sendIgMessage(
  orgId: string,
  conversationId: string,
  text: string,
  clientRequestId: string
): Promise<{ success: boolean }> {
  return igFetch<{ success: boolean }>('/api/ig/send', {
    method: 'POST',
    body: JSON.stringify({ orgId, conversationId, text, clientRequestId }),
  });
}

export async function hideIgMessage(orgId: string, messageId: string): Promise<{ success: boolean }> {
  return igFetch<{ success: boolean }>('/api/ig/messages/hide', {
    method: 'POST',
    body: JSON.stringify({ orgId, messageId }),
  });
}
