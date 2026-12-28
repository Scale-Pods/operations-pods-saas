export interface WhatsappConfigResponse {
  success: boolean;
  error?: string;
  app_id: string;
  config_id: string;
  graph_version: string;
  is_configured: boolean;
}

export interface WhatsappTemplateItem {
  id?: string;
  name: string;
  status: string;
  category?: string;
  language?: string;
  reason?: string;
  error?: string;
  updated_at?: string;
}

export interface WhatsappPaymentStatus {
  account_review_status: string;
  has_billing_activity: boolean;
  last_billing_event?: { event_name?: string; event_time?: string } | null;
  billing_hub_url: string;
}

export interface WhatsappIntegrationRecord {
  id: string;
  organisation_id: string;
  provider: string;
  status: string;
  waba_id: string;
  phone_number_id: string;
  phone_number: string;
  verified_name: string;
  business_id: string;
  metadata?: {
    verified_name?: string;
    business_id?: string;
    connected_at_timestamp?: string;
    webhook_subscribed?: boolean;
    phone_registered?: boolean;
    templates?: WhatsappTemplateItem[];
    templates_synced_at?: string;
    payment?: WhatsappPaymentStatus;
  };
  connected_by?: string;
  created_at: string;
  updated_at: string;
}

export interface WhatsappMessageLogItem {
  id: string;
  audit_run_id?: string | null;
  party_name?: string;
  recipient_phone: string;
  direction: 'outbound' | 'inbound';
  message_type: string;
  template_name?: string;
  message_body?: string;
  delivery_state: string;
  error_detail?: string;
  provider_message_id?: string;
  fallback_used: boolean;
  created_at: string;
}

export interface WhatsappStatusResponse {
  success: boolean;
  error?: string;
  plan_tier: string;
  plan_allowed: boolean;
  connected: boolean;
  integration: WhatsappIntegrationRecord | null;
  recent_messages: WhatsappMessageLogItem[];
}

async function requestWa<T>(url: string, init: RequestInit = {}): Promise<T> {
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers || {})
      }
    });
    const text = await res.text();
    try {
      return JSON.parse(text) as T;
    } catch {
      return {
        success: false,
        error: `Invalid response from ${url} (HTTP ${res.status}).`
      } as T;
    }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : `Request failed for ${url}`
    } as T;
  }
}

export function fetchWhatsappConfig() {
  return requestWa<WhatsappConfigResponse>('/api/audit/whatsapp/config', { method: 'GET' });
}

export function fetchWhatsappStatus(orgId: string, orgSlug?: string) {
  const qs = new URLSearchParams({ orgId, ...(orgSlug ? { orgSlug } : {}) });
  return requestWa<WhatsappStatusResponse>(`/api/audit/whatsapp/status?${qs.toString()}`, {
    method: 'GET'
  });
}

export function completeWhatsappEmbeddedSignup(payload: {
  orgId: string;
  orgSlug?: string;
  code: string;
  waba_id?: string;
  phone_number_id?: string;
  business_id?: string;
  pin?: string;
}) {
  return requestWa<{ success: boolean; error?: string; integration?: WhatsappIntegrationRecord }>(
    '/api/audit/whatsapp/embedded-signup',
    {
      method: 'POST',
      body: JSON.stringify(payload)
    }
  );
}

export function disconnectWhatsapp(orgId: string, orgSlug?: string) {
  return requestWa<{ success: boolean; error?: string; disconnected?: boolean }>(
    '/api/audit/whatsapp',
    {
      method: 'DELETE',
      body: JSON.stringify({ orgId, orgSlug })
    }
  );
}

export function syncWhatsappTemplates(orgId: string, orgSlug?: string, provisionMissing = true) {
  if (!provisionMissing) {
    const qs = new URLSearchParams({ orgId, ...(orgSlug ? { orgSlug } : {}) });
    return requestWa<{ success: boolean; error?: string; templates?: WhatsappTemplateItem[] }>(
      `/api/audit/whatsapp/templates?${qs.toString()}`,
      { method: 'GET' }
    );
  }
  return requestWa<{ success: boolean; error?: string; templates?: WhatsappTemplateItem[] }>(
    '/api/audit/whatsapp/templates',
    {
      method: 'POST',
      body: JSON.stringify({ orgId, orgSlug })
    }
  );
}

export function checkWhatsappPayment(orgId: string, orgSlug?: string) {
  const qs = new URLSearchParams({ orgId, ...(orgSlug ? { orgSlug } : {}) });
  return requestWa<{ success: boolean; error?: string; payment?: WhatsappPaymentStatus }>(
    `/api/audit/whatsapp/payment?${qs.toString()}`,
    { method: 'GET' }
  );
}

export function sendTestWhatsapp(payload: {
  orgId: string;
  orgSlug?: string;
  toPhone: string;
  message?: string;
  useTemplate?: boolean;
}) {
  return requestWa<{
    success: boolean;
    error?: string;
    wamid?: string;
    delivery_state?: string;
    fallback_used?: boolean;
    sender_phone?: string;
  }>('/api/audit/whatsapp/test', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
}
