import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  MessageSquare,
  Plug,
  RefreshCw,
  Unplug,
} from 'lucide-react';
import {
  checkMetaSubscriptionStatus,
  clearSupabaseAccessToken,
  connectMetaPage,
  disconnectMetaPage,
  fetchMetaConnectionStatus,
  fetchMetaPages,
  getSupabaseAccessToken,
  loginMetaReviewUser,
  MetaConnectionInfo,
  MetaPageOption,
  startMetaOAuth,
  subscribeMetaWebhook,
} from '../../lib/metaApi';
import { P2InstagramCard } from './P2InstagramCard';

interface P2ChannelIntegrationsSectionProps {
  organisationId: string;
}

export const P2ChannelIntegrationsSection: React.FC<P2ChannelIntegrationsSectionProps> = ({
  organisationId,
}) => {
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [savingPage, setSavingPage] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState<MetaConnectionInfo | null>(null);
  const [connected, setConnected] = useState(false);

  const [oauthState, setOauthState] = useState<string | null>(null);
  const [pages, setPages] = useState<MetaPageOption[]>([]);
  const [selectedPageId, setSelectedPageId] = useState<string>('');
  const [loadingPages, setLoadingPages] = useState(false);
  const [retryingSub, setRetryingSub] = useState(false);
  const [checkingSub, setCheckingSub] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => Boolean(getSupabaseAccessToken()));
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const loadStatus = useCallback(async () => {
    if (!organisationId || !isAuthenticated) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchMetaConnectionStatus(organisationId);
      setConnected(res.connected);
      setConnection(res.connection);
    } catch (err: any) {
      setError(err?.message || 'Failed to load Facebook Messenger connection status.');
    } finally {
      setLoading(false);
    }
  }, [organisationId]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (!organisationId) return;
    const params = new URLSearchParams(window.location.search);
    const metaOauth = params.get('meta_oauth');
    if (!metaOauth) return;

    const clearOAuthParams = () => {
      const url = new URL(window.location.href);
      url.searchParams.delete('meta_oauth');
      url.searchParams.delete('state');
      url.searchParams.delete('organisationId');
      url.searchParams.delete('message');
      window.history.replaceState({}, '', url.toString());
    };

    if (metaOauth === 'error') {
      setError(params.get('message') || 'Facebook authorisation failed.');
      clearOAuthParams();
      return;
    }

    if (metaOauth === 'select_page') {
      const state = params.get('state') || '';
      const callbackOrgId = params.get('organisationId') || '';
      if (!state || (callbackOrgId && callbackOrgId !== organisationId)) {
        setError('OAuth session does not match the selected organisation.');
        clearOAuthParams();
        return;
      }

      setOauthState(state);
      setLoadingPages(true);
      setError(null);
      fetchMetaPages(organisationId, state)
        .then((list) => {
          setPages(list);
          if (list.length > 0) {
            setSelectedPageId(list[0].id);
          } else {
            setError('No Facebook Pages were returned for your account.');
          }
        })
        .catch((err: any) => {
          setError(err?.message || 'Failed to load available Facebook Pages.');
        })
        .finally(() => {
          setLoadingPages(false);
          clearOAuthParams();
        });
    }
  }, [organisationId]);

  const handleConnect = async () => {
    if (!organisationId) return;
    setConnecting(true);
    setError(null);
    try {
      const authUrl = await startMetaOAuth(organisationId);
      window.location.href = authUrl;
    } catch (err: any) {
      setError(err?.message || 'Failed to start Facebook OAuth.');
      setConnecting(false);
    }
  };

  const handleSavePage = async () => {
    if (!organisationId || !oauthState || !selectedPageId) return;
    setSavingPage(true);
    setError(null);
    try {
      await connectMetaPage(organisationId, oauthState, selectedPageId);
      setOauthState(null);
      setPages([]);
      setSelectedPageId('');
      await loadStatus();
    } catch (err: any) {
      setError(err?.message || 'Failed to connect selected Facebook Page.');
    } finally {
      setSavingPage(false);
    }
  };

  const handleDisconnect = async () => {
    if (!organisationId) return;
    setDisconnecting(true);
    setError(null);
    try {
      await disconnectMetaPage(organisationId);
      setConnected(false);
      setConnection(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to disconnect Facebook Page.');
    } finally {
      setDisconnecting(false);
    }
  };

  const handleRetrySubscription = async () => {
    if (!organisationId) return;
    setRetryingSub(true);
    setError(null);
    try {
      const updated = await subscribeMetaWebhook(organisationId);
      setConnection(updated);
      setConnected(updated.connection_status === 'connected');
    } catch (err: any) {
      setError(err?.message || 'Failed to subscribe Page to webhooks.');
      await loadStatus();
    } finally {
      setRetryingSub(false);
    }
  };

  const handleCheckSubscription = async () => {
    if (!organisationId) return;
    setCheckingSub(true);
    setError(null);
    try {
      const res = await checkMetaSubscriptionStatus(organisationId);
      if (res.connection) {
        setConnection(res.connection);
        setConnected(res.connection.connection_status === 'connected');
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to check webhook subscription status.');
    } finally {
      setCheckingSub(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setError(null);
    try {
      await loginMetaReviewUser(loginEmail, loginPassword);
      setIsAuthenticated(true);
      setLoginPassword('');
    } catch (err: any) {
      setError(err?.message || 'Sign-in failed.');
    } finally {
      setLoggingIn(false);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Channel Integrations</h2>
          <p className="text-sm text-slate-400 mt-1">
            Sign in with your Supabase organisation account to manage Facebook Messenger.
          </p>
        </div>
        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}
        <form onSubmit={handleLogin} className="liquid-glass-card rounded-2xl p-5 border border-white/10 space-y-4 max-w-md">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Email</label>
            <input
              type="email"
              required
              value={loginEmail}
              onChange={(e) => setLoginEmail(e.target.value)}
              placeholder="agent@company.com"
              className="w-full px-3 py-2 rounded-xl bg-slate-900/70 border border-white/15 text-white text-sm focus:outline-none focus:border-blue-400"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Password</label>
            <input
              type="password"
              required
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2 rounded-xl bg-slate-900/70 border border-white/15 text-white text-sm focus:outline-none focus:border-blue-400"
            />
          </div>
          <button
            type="submit"
            disabled={loggingIn}
            className="w-full px-4 py-2 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-400 hover:to-indigo-500 text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {loggingIn && <Loader2 className="w-4 h-4 animate-spin" />}
            {loggingIn ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-white">Channel Integrations</h2>
          <p className="text-sm text-slate-400 mt-1">
            Connect external messaging channels to your organisation.
          </p>
        </div>
        <button
          onClick={() => {
            clearSupabaseAccessToken();
            setIsAuthenticated(false);
            setConnection(null);
            setConnected(false);
          }}
          className="p2-signout-btn px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs text-slate-300"
        >
          Sign Out
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{error}</span>
        </div>
      )}

      <div className="liquid-glass-card rounded-2xl p-5 border border-white/10 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p2-fb-icon-box w-11 h-11 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-blue-300">
              <MessageSquare className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-semibold text-white">Facebook Messenger</h3>
                {loading ? (
                  <span className="px-2 py-0.5 rounded-full text-xs bg-white/10 text-slate-300">
                    Checking...
                  </span>
                ) : savingPage || retryingSub ? (
                  <span className="px-2 py-0.5 rounded-full text-xs bg-blue-500/20 text-blue-300 border border-blue-400/30">
                    Subscribing to Webhooks...
                  </span>
                ) : connection?.connection_status === 'reauth_required' ? (
                  <span className="px-2 py-0.5 rounded-full text-xs bg-amber-500/20 text-amber-300 border border-amber-400/30">
                    Reauthorization Required
                  </span>
                ) : connection?.connection_status === 'error' ? (
                  <span className="px-2 py-0.5 rounded-full text-xs bg-rose-500/20 text-rose-300 border border-rose-400/30">
                    Connection Error
                  </span>
                ) : connected ? (
                  <span className="px-2 py-0.5 rounded-full text-xs bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    Connected
                  </span>
                ) : (
                  <span className="p2-not-connected-badge px-2 py-0.5 rounded-full text-xs bg-slate-500/20 text-slate-300 border border-slate-400/20">
                    Not Connected
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Connect a Facebook Page to receive and manage Messenger conversations.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {connection && (
              <>
                <button
                  onClick={handleCheckSubscription}
                  disabled={checkingSub || loading}
                  className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-slate-200 text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingSub ? 'animate-spin' : ''}`} />
                  Check Status
                </button>
                {!connection.webhook_subscribed && connection.connection_status !== 'reauth_required' && (
                  <button
                    onClick={handleRetrySubscription}
                    disabled={retryingSub || loading}
                    className="px-3 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 text-amber-200 text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {retryingSub && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Retry Subscription
                  </button>
                )}
                <button
                  onClick={handleConnect}
                  disabled={connecting || loading || loadingPages}
                  className="p2-reconnect-btn px-3 py-2 rounded-xl bg-blue-500/20 hover:bg-blue-500/30 border border-blue-400/30 text-blue-200 text-xs font-medium flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Plug className="w-3.5 h-3.5" />
                  Reconnect
                </button>
                <button
                  onClick={handleDisconnect}
                  disabled={disconnecting || loading}
                  className="px-3 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/30 text-rose-200 text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                >
                  {disconnecting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Unplug className="w-3.5 h-3.5" />
                  )}
                  Disconnect
                </button>
              </>
            )}
            {!connection && (
              <button
                onClick={handleConnect}
                disabled={connecting || loading || loadingPages}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-400 hover:to-indigo-500 text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-50"
              >
                {connecting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Plug className="w-4 h-4" />
                )}
                {connecting ? 'Connecting...' : 'Connect Facebook'}
              </button>
            )}
          </div>
        </div>

        {connection && (
          <div className="pt-3 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
            <div>
              <span className="text-slate-400 block text-xs">Facebook Page</span>
              <span className="text-white font-medium">{connection.page_name}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-xs">Page ID</span>
              <span className="text-slate-200 font-mono text-xs">{connection.page_id}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-xs">Webhook Subscription</span>
              <span className={`text-xs font-medium ${connection.webhook_subscribed ? 'text-emerald-300' : 'text-amber-300'}`}>
                {connection.webhook_subscribed ? 'Subscribed (Active)' : 'Not Subscribed'}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block text-xs">Last Connected</span>
              <span className="text-slate-200 text-xs">
                {connection.last_connected_at
                  ? new Date(connection.last_connected_at).toLocaleString()
                  : new Date(connection.updated_at).toLocaleString()}
              </span>
            </div>
            {connection.webhook_subscription_error && (
              <div className="sm:col-span-2 lg:col-span-4 text-xs text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2">
                {connection.webhook_subscription_error}
              </div>
            )}
          </div>
        )}

        {loadingPages && (
          <div className="pt-3 border-t border-white/10 flex items-center gap-2 text-sm text-slate-300">
            <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
            <span>Loading available Facebook Pages...</span>
          </div>
        )}

        {!loadingPages && pages.length > 0 && oauthState && (
          <div className="pt-4 border-t border-white/10 space-y-3">
            <label className="block text-sm font-medium text-slate-200">
              Select a Facebook Page to connect
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={selectedPageId}
                onChange={(e) => setSelectedPageId(e.target.value)}
                className="flex-1 min-w-[220px] px-3 py-2 rounded-xl bg-slate-900/70 border border-white/15 text-white text-sm focus:outline-none focus:border-blue-400"
              >
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.id})
                  </option>
                ))}
              </select>
              <button
                onClick={handleSavePage}
                disabled={savingPage || !selectedPageId}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-sm font-semibold flex items-center gap-2 disabled:opacity-50"
              >
                {savingPage && <Loader2 className="w-4 h-4 animate-spin" />}
                {savingPage ? 'Saving...' : 'Save Page'}
              </button>
            </div>
          </div>
        )}
      </div>

      <P2InstagramCard organisationId={organisationId} />
    </div>
  );
};
