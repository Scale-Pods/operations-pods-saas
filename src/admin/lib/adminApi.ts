import {
  AdminCustomer,
  AdminContact,
  AdminImportItem,
  AdminOrder,
  AdminOrgMembership,
  AdminOrganization,
  AdminOutreach,
  AdminOverviewPayload,
  AdminPrediction,
  AdminUserRecord,
  AdminUserSession,
  P2IndustryPack,
  P2IndustryPackArticle,
  P2IndustryPackUpload
} from '../types';

export interface ApiErrorResult {
  ok: false;
  status: number;
  code?: string;
  error: string;
  backendUnavailable?: boolean;
}

export type ApiResult<T> = ({ ok: true } & T) | ApiErrorResult;

async function requestAdminJson<T>(path: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const res = await fetch(`/api/admin${path}`, {
      ...init,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers || {})
      }
    });

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        status: res.status,
        code: 'BACKEND_UNAVAILABLE',
        backendUnavailable: true,
        error:
          'Admin API backend (/api/admin/*) is not running in this environment. Start with `npm run dev` or deploy a standalone backend server.'
      };
    }

    const data = await res.json();
    if (!res.ok || data?.success === false) {
      return {
        ok: false,
        status: res.status,
        code: data?.code,
        error: data?.error || `Request failed with HTTP ${res.status}`
      };
    }

    return { ok: true, ...data };
  } catch (err: any) {
    return {
      ok: false,
      status: 0,
      code: 'NETWORK_ERROR',
      error: err?.message || 'Unable to reach Admin API.'
    };
  }
}

export const adminApi = {
  checkSession: () =>
    requestAdminJson<{ authenticated: boolean; isAdmin: boolean; admin?: AdminUserSession; userEmail?: string }>(
      '/auth/session'
    ),

  login: (email: string, password: string) =>
    requestAdminJson<{ admin: AdminUserSession }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    }),

  logout: () =>
    requestAdminJson<{}>('/auth/logout', {
      method: 'POST'
    }),

  getOverview: () => requestAdminJson<AdminOverviewPayload>('/overview'),

  getOrganizations: () => requestAdminJson<{ organizations: AdminOrganization[] }>('/organizations'),

  updateOrganization: (id: string, updates: Partial<AdminOrganization>) =>
    requestAdminJson<{ organization: AdminOrganization }>(`/organizations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(updates)
    }),

  getUsers: () =>
    requestAdminJson<{
      users: AdminUserRecord[];
      memberships: AdminOrgMembership[];
      platformAdminsTableExists: boolean;
      platformAdmins: any[];
      warnings: string[];
    }>('/users'),

  getCustomers: () =>
    requestAdminJson<{
      organizations: { id: string; organization_name: string }[];
      customers: AdminCustomer[];
      contacts: AdminContact[];
      warnings: string[];
    }>('/customers'),

  getOrders: () =>
    requestAdminJson<{
      organizations: { id: string; organization_name: string }[];
      orders: AdminOrder[];
      sharedTableExists: boolean;
    }>('/orders'),

  getPredictions: () =>
    requestAdminJson<{
      organizations: { id: string; organization_name: string }[];
      predictions: AdminPrediction[];
      sharedTableExists: boolean;
    }>('/predictions'),

  getOutreach: () =>
    requestAdminJson<{
      organizations: { id: string; organization_name: string }[];
      outreach: AdminOutreach[];
      sharedTableExists: boolean;
    }>('/outreach'),

  getQuotations: () =>
    requestAdminJson<{
      schemaVerified: boolean;
      tableExists: boolean;
      errorDetail?: string;
      note?: string;
      columns: string[];
      quotations: Record<string, any>[];
      organizations: { id: string; organization_name: string }[];
    }>('/quotations'),

  getImports: () =>
    requestAdminJson<{
      organizations: { id: string; organization_name: string }[];
      imports: AdminImportItem[];
      jobHistorySupported: boolean;
      missingCapabilityNote: string;
    }>('/imports'),

  getIntegrations: (probe = false) =>
    requestAdminJson<{
      integrations: {
        supabase: any;
        claude: any;
        googleSheets: any;
        n8n: any;
      };
    }>(`/integrations${probe ? '?probe=1' : ''}`),

  getLogs: () =>
    requestAdminJson<{
      tableExists: boolean;
      logs: any[];
      missingCapabilityNote?: string;
    }>('/logs'),

  getP2Data: () =>
    requestAdminJson<{
      packs: P2IndustryPack[];
      uploads: P2IndustryPackUpload[];
      orgCountsByPackId: Record<string, number>;
    }>('/p2/packs'),

  getP2PackArticles: (packId: string) =>
    requestAdminJson<{
      articles: P2IndustryPackArticle[];
    }>(`/p2/packs/${packId}/articles`),

  createP2Upload: (payload: {
    packId?: string;
    newIndustryName?: string;
    mode: 'add' | 'replace';
    fileName: string;
    contentType: string;
    fileBase64: string;
  }) =>
    requestAdminJson<{
      pack: P2IndustryPack;
      upload: P2IndustryPackUpload;
    }>('/p2/uploads', {
      method: 'POST',
      body: JSON.stringify(payload)
    }),

  updateP2ArticleStatus: (articleId: string, status: 'published' | 'approved' | 'archived') =>
    requestAdminJson<{
      article: P2IndustryPackArticle;
    }>(`/p2/articles/${articleId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status })
    })
};
