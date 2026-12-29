import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Loader2,
  MessageSquare,
  RefreshCw,
  Unplug,
} from 'lucide-react';
import {
  disconnectIg,
  fetchIgStatus,
  formatIgError,
  IgAccountInfo,
  startIgConnect,
} from '../../lib/igApi';
import { getSupabaseAccessToken } from '../../lib/metaApi';
import { P2InstagramInboxDrawer } from './P2InstagramInboxDrawer';

interface P2InstagramCardProps {
  organisationId: string;
}

export const P2InstagramCard: React.FC<P2InstagramCardProps> = ({ organisationId }) => {
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [account, setAccount] = useState<IgAccountInfo | null>(null);
  const [role, setRole] = useState<string>('member');
  const connectLockRef = useRef(false);

  const isAdmin = role === 'owner' || role === 'admin';

  const loadStatus = useCallback(async () => {
    if (!organisationId || !getSupabaseAccessToken()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setStatusError(null);
    try {
      const res = await fetchIgStatus(organisationId);
      setAccount(res.account);
      setRole(res.role || 'member');
    } catch (err) {
      setStatusError(formatIgError(err));
    } finally {
      setLoading(false);
    }
  }, [organisationId]);

  useEffect(() => {
    setInboxOpen(false);
    setConfirmDisconnect(false);
    setActionError(null);
    loadStatus();
  }, [loadStatus]);

  const handleConnect = async () => {
    if (connectLockRef.current || connecting || !organisationId) return;
    connectLockRef.current = true;
    setConnecting(true);
    setActionError(null);
    try {
      const { authorizeUrl } = await startIgConnect(organisationId);
      window.location.href = authorizeUrl;
    } catch (err) {
      setActionError(formatIgError(err));
      setConnecting(false);
      connectLockRef.current = false;
    }
  };

  const handleDisconnect = async () => {
    if (disconnecting || !organisationId) return;
    setDisconnecting(true);
    setActionError(null);
    try {
      await disconnectIg(organisationId);
      setConfirmDisconnect(false);
      await loadStatus();
    } catch (err) {
      setActionError(formatIgError(err));
    } finally {
      setDisconnecting(false);
    }
  };

  const status = account?.status || 'disconnected';
  const isConnected = !statusError && status === 'connected';
  const isReauth = !statusError && status === 'reauth_required';
  const isDisconnected = !statusError && !isConnected && !isReauth;

  return (
    <>
      <div className="liquid-glass-card rounded-2xl p-5 border border-white/10 space-y-4">
        {/* Header: Icon + Title + Badge on left, Actions on right */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p2-ig-icon-box w-11 h-11 rounded-xl bg-pink-500/20 border border-pink-400/30 flex items-center justify-center text-pink-300 shrink-0">
              <Camera className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-semibold text-white">Instagram</h3>
                {loading ? (
                  <span className="p2-not-connected-badge px-2 py-0.5 rounded-full text-xs bg-white/10 text-slate-300">
                    Checking...
                  </span>
                ) : statusError ? (
                  <span className="px-2 py-0.5 rounded-full text-xs bg-rose-500/20 text-rose-300 border border-rose-400/30">
                    Status Unavailable
                  </span>
                ) : connecting ? (
                  <span className="px-2 py-0.5 rounded-full text-xs bg-pink-500/20 text-pink-300 border border-pink-400/30">
                    Connecting...
                  </span>
                ) : isConnected ? (
                  <span className="px-2 py-0.5 rounded-full text-xs bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    Connected
                  </span>
                ) : isReauth ? (
                  <span className="px-2 py-0.5 rounded-full text-xs bg-amber-500/20 text-amber-300 border border-amber-400/30">
                    Reconnect Required
                  </span>
                ) : (
                  <span className="p2-not-connected-badge px-2 py-0.5 rounded-full text-xs bg-white/10 text-slate-300">
                    Not Connected
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Receive and reply to Instagram Direct messages. Requires a Business or Creator account.
              </p>
            </div>
          </div>

          {/* Right-side actions */}
          <div className="flex flex-wrap items-center gap-2">
            {!loading && statusError && (
              <button
                type="button"
                onClick={loadStatus}
                className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </button>
            )}

            {!loading && isConnected && (
              <>
                <button
                  type="button"
                  onClick={() => setInboxOpen(true)}
                  className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-400 hover:to-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Open inbox
                </button>

                {isAdmin && !confirmDisconnect && (
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnect(true)}
                    className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-medium text-slate-300 inline-flex items-center gap-1.5"
                  >
                    <Unplug className="w-3.5 h-3.5" />
                    Disconnect
                  </button>
                )}
              </>
            )}

            {!loading && isReauth && isAdmin && (
              <button
                type="button"
                disabled={connecting}
                onClick={handleConnect}
                className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {connecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                {connecting ? 'Connecting...' : 'Reconnect Instagram'}
              </button>
            )}

            {!loading && isDisconnected && isAdmin && (
              <button
                type="button"
                disabled={connecting}
                onClick={handleConnect}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-400 hover:to-indigo-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                {connecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
                {connecting ? 'Connecting...' : 'Connect Instagram'}
              </button>
            )}

            {!loading && isDisconnected && !isAdmin && (
              <span className="text-xs text-slate-400">Admin required to connect</span>
            )}
          </div>
        </div>

        {/* Status error banner */}
        {!loading && statusError && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{statusError}</span>
            </div>
            <button
              type="button"
              onClick={loadStatus}
              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-medium text-rose-100 shrink-0"
            >
              Retry
            </button>
          </div>
        )}

        {/* Action error banner (connect/disconnect) */}
        {!loading && actionError && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-medium text-rose-100 shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Disconnect confirmation */}
        {!loading && isConnected && isAdmin && confirmDisconnect && (
          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-amber-200">
              Disconnect @{account?.username || 'Instagram'}? You will stop receiving Instagram messages.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={disconnecting}
                onClick={handleDisconnect}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white disabled:opacity-50"
              >
                {disconnecting ? 'Disconnecting...' : 'Confirm Disconnect'}
              </button>
              <button
                type="button"
                disabled={disconnecting}
                onClick={() => setConfirmDisconnect(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white/10 hover:bg-white/15 text-slate-200"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Connected details row */}
        {!loading && isConnected && account && (
          <div className="border-t border-white/10 pt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <span className="text-slate-400 block">Username</span>
              <span className="text-white font-medium">@{account.username || 'instagram'}</span>
            </div>
            <div>
              <span className="text-slate-400 block">Status</span>
              <span className="text-emerald-300 font-medium capitalize">{account.status}</span>
            </div>
            <div>
              <span className="text-slate-400 block">Token expiry</span>
              <span className="text-slate-200 font-medium">
                {account.token_expires_at
                  ? new Date(account.token_expires_at).toLocaleDateString()
                  : 'N/A'}
              </span>
            </div>
          </div>
        )}
      </div>

      <P2InstagramInboxDrawer
        open={inboxOpen}
        onClose={() => setInboxOpen(false)}
        organisationId={organisationId}
      />
    </>
  );
};
