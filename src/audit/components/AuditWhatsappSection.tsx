import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  MessageSquare,
  Phone,
  Plug,
  RefreshCw,
  Send,
  ShieldCheck,
  Unplug
} from 'lucide-react';
import { fetchAuditDocumentUrl } from '../lib/auditApi';
import {
  checkWhatsappPayment,
  completeWhatsappEmbeddedSignup,
  disconnectWhatsapp,
  fetchWhatsappConfig,
  fetchWhatsappStatus,
  sendTestWhatsapp,
  sendWhatsappReply,
  syncWhatsappTemplates,
  type WhatsappAttachmentItem,
  type WhatsappConfigResponse,
  type WhatsappStatusResponse
} from '../lib/auditWhatsappApi';
import { AuditDocumentPreview } from './AuditDocumentPreview';

declare global {
  interface Window {
    fbAsyncInit?: () => void;
    FB?: {
      init: (opts: { appId: string; autoLogAppEvents?: boolean; xfbml?: boolean; version: string }) => void;
      login: (
        cb: (response: { authResponse?: { code?: string }; status?: string }) => void,
        opts: Record<string, unknown>
      ) => void;
    };
  }
}

interface AuditWhatsappSectionProps {
  orgId: string;
  orgSlug: string;
  planTier: string;
}

const FACEBOOK_ALLOWED_HOST_RE = /(^|\.)facebook\.com$/i;

function loadFacebookSdk(appId: string, version: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.FB) {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: true, version });
      resolve();
      return;
    }

    window.fbAsyncInit = () => {
      try {
        window.FB?.init({ appId, autoLogAppEvents: true, xfbml: true, version });
        resolve();
      } catch (err) {
        reject(err);
      }
    };

    const existing = document.getElementById('facebook-jssdk');
    if (existing) {
      const checkTimer = window.setInterval(() => {
        if (window.FB) {
          window.clearInterval(checkTimer);
          window.FB.init({ appId, autoLogAppEvents: true, xfbml: true, version });
          resolve();
        }
      }, 150);
      window.setTimeout(() => {
        window.clearInterval(checkTimer);
        if (!window.FB) reject(new Error('Facebook SDK timed out while initializing.'));
      }, 10000);
      return;
    }

    const js = document.createElement('script');
    js.id = 'facebook-jssdk';
    js.src = 'https://connect.facebook.net/en_US/sdk.js';
    js.async = true;
    js.defer = true;
    js.onerror = () => reject(new Error('Failed to load Facebook JS SDK (check ad-blocker or network).'));
    document.body.appendChild(js);
  });
}

function templateBadgeClass(status: string): string {
  const s = String(status || '').toUpperCase();
  if (s === 'APPROVED') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';
  if (s === 'REJECTED' || s === 'ERROR' || s === 'DISABLED') return 'bg-rose-500/15 text-rose-300 border-rose-500/35';
  return 'bg-amber-500/15 text-amber-300 border-amber-500/35';
}

export const AuditWhatsappSection: React.FC<AuditWhatsappSectionProps> = ({
  orgId,
  orgSlug,
  planTier
}) => {
  const [config, setConfig] = useState<WhatsappConfigResponse | null>(null);
  const [statusData, setStatusData] = useState<WhatsappStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [syncingTpl, setSyncingTpl] = useState(false);
  const [checkingPay, setCheckingPay] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [testPhone, setTestPhone] = useState('');
  const [testUseTemplate, setTestUseTemplate] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<{
    key: string;
    fileName: string;
    mimeType?: string;
    signedUrl: string;
  } | null>(null);
  const [loadingAttKey, setLoadingAttKey] = useState<string | null>(null);
  const [replyTargetPhone, setReplyTargetPhone] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const sessionInfoRef = useRef<{
    waba_id?: string;
    phone_number_id?: string;
    business_id?: string;
  }>({});

  const planAllowed = planTier === 'growth' || planTier === 'enterprise';

  const loadAll = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    try {
      const [cfgRes, stRes] = await Promise.all([
        fetchWhatsappConfig(),
        fetchWhatsappStatus(orgId, orgSlug)
      ]);
      if (cfgRes.success) setConfig(cfgRes);
      if (stRes.success) setStatusData(stRes);
      else if (stRes.error) setErrorMsg(stRes.error);
    } finally {
      setLoading(false);
    }
  }, [orgId, orgSlug]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  // Preload Facebook JS SDK when config & plan are ready
  useEffect(() => {
    if (!planAllowed || !config?.app_id) return;
    loadFacebookSdk(config.app_id, config.graph_version || 'v27.0').catch(() => {
      // Deferred error surfaced if user clicks Connect WhatsApp
    });
  }, [planAllowed, config?.app_id, config?.graph_version]);

  // Listen for Meta Embedded Signup postMessage session events
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      try {
        const originHost = new URL(event.origin).hostname;
        if (!FACEBOOK_ALLOWED_HOST_RE.test(originHost)) return;
      } catch {
        return;
      }

      let data = event.data;
      if (typeof data === 'string') {
        try {
          data = JSON.parse(data);
        } catch {
          return;
        }
      }
      if (!data || data.type !== 'WA_EMBEDDED_SIGNUP') return;

      const evtName = String(data.event || '').toUpperCase();
      if (
        evtName === 'FINISH' ||
        evtName === 'FINISH_ONLY_WABA' ||
        evtName === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING'
      ) {
        sessionInfoRef.current = {
          waba_id: data.data?.waba_id ? String(data.data.waba_id) : sessionInfoRef.current.waba_id,
          phone_number_id: data.data?.phone_number_id
            ? String(data.data.phone_number_id)
            : sessionInfoRef.current.phone_number_id,
          business_id: data.data?.business_id
            ? String(data.data.business_id)
            : sessionInfoRef.current.business_id
        };
      } else if (evtName === 'CANCEL') {
        setConnecting(false);
        setErrorMsg('WhatsApp Embedded Signup was cancelled before completion.');
      } else if (evtName === 'ERROR') {
        setConnecting(false);
        setErrorMsg(data.data?.error_message || 'Meta Embedded Signup reported an error.');
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const finalizeEmbeddedSignup = async (code: string) => {
    try {
      // Wait briefly if WA_EMBEDDED_SIGNUP postMessage is slightly behind FB.login callback
      if (!sessionInfoRef.current.phone_number_id && !sessionInfoRef.current.waba_id) {
        await new Promise((r) => setTimeout(r, 450));
      }

      const res = await completeWhatsappEmbeddedSignup({
        orgId,
        orgSlug,
        code,
        waba_id: sessionInfoRef.current.waba_id,
        phone_number_id: sessionInfoRef.current.phone_number_id,
        business_id: sessionInfoRef.current.business_id
      });

      if (!res.success) {
        setErrorMsg(res.error || 'Failed to finalize WhatsApp Business connection.');
      } else {
        setSuccessMsg(
          `Connected ${res.integration?.verified_name || res.integration?.phone_number || 'WhatsApp Business'} successfully.`
        );
        await loadAll();
      }
    } finally {
      setConnecting(false);
    }
  };

  const handleConnect = async () => {
    if (!config?.app_id || !config?.config_id) {
      setErrorMsg('WhatsApp Meta App credentials are not configured yet on the server.');
      return;
    }

    setErrorMsg('');
    setSuccessMsg('');
    setConnecting(true);
    sessionInfoRef.current = {};

    try {
      await loadFacebookSdk(config.app_id, config.graph_version || 'v27.0');
      if (!window.FB) {
        throw new Error('Facebook SDK unavailable.');
      }

      window.FB.login(
        (response) => {
          const code = response?.authResponse?.code;
          if (!code) {
            setConnecting(false);
            return;
          }
          void finalizeEmbeddedSignup(code);
        },
        {
          config_id: config.config_id,
          response_type: 'code',
          override_default_response_type: true,
          extras: {
            version: 'v4',
            setup: {}
          }
        }
      );
    } catch (err) {
      setConnecting(false);
      setErrorMsg(err instanceof Error ? err.message : 'Could not launch Meta Embedded Signup.');
    }
  };

  const handleDisconnect = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setDisconnecting(true);
    try {
      const res = await disconnectWhatsapp(orgId, orgSlug);
      if (!res.success) {
        setErrorMsg(res.error || 'Could not disconnect WhatsApp Business account.');
      } else {
        setSuccessMsg('Disconnected WhatsApp Business account.');
        await loadAll();
      }
    } finally {
      setDisconnecting(false);
    }
  };

  const handleSyncTemplates = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    setSyncingTpl(true);
    try {
      const res = await syncWhatsappTemplates(orgId, orgSlug, true);
      if (!res.success) {
        setErrorMsg(res.error || 'Failed to sync Meta templates.');
      } else {
        const list = res.templates || [];
        const errored = list.filter((t) => String(t.status || '').toUpperCase() === 'ERROR' || String(t.status || '').toUpperCase() === 'REJECTED');
        if (errored.length > 0) {
          setErrorMsg(
            errored
              .map((t) => `${t.name}: ${t.error || t.reason || t.status}`)
              .join(' · ')
          );
        } else {
          setSuccessMsg(`Synced ${list.length} Meta template(s).`);
        }
        await loadAll();
      }
    } finally {
      setSyncingTpl(false);
    }
  };

  const handleCheckPayment = async () => {
    setErrorMsg('');
    setCheckingPay(true);
    try {
      const res = await checkWhatsappPayment(orgId, orgSlug);
      if (!res.success) {
        setErrorMsg(res.error || 'Could not check WABA billing status.');
      } else {
        setSuccessMsg('Refreshed Meta WABA billing & review status.');
        await loadAll();
      }
    } finally {
      setCheckingPay(false);
    }
  };

  const handleTestSend = async () => {
    if (!testPhone.trim()) return;
    setErrorMsg('');
    setSuccessMsg('');
    setSendingTest(true);
    try {
      const res = await sendTestWhatsapp({
        orgId,
        orgSlug,
        toPhone: testPhone.trim(),
        useTemplate: testUseTemplate
      });
      if (!res.success) {
        setErrorMsg(res.error || 'Test WhatsApp send failed.');
      } else {
        setSuccessMsg(
          `Test message queued via ${res.sender_phone || 'Connected WABA'} · ID: ${res.wamid || 'sent'}`
        );
        await loadAll();
      }
    } finally {
      setSendingTest(false);
    }
  };

  const handleOpenAttachment = async (key: string, att: WhatsappAttachmentItem, downloadOnly = false) => {
    if (!att.storage_path) return;
    if (!downloadOnly && previewAttachment?.key === key) {
      setPreviewAttachment(null);
      return;
    }
    setLoadingAttKey(key);
    try {
      const res = await fetchAuditDocumentUrl({ orgId, orgSlug, storagePath: att.storage_path });
      if (!res.success || !res.signedUrl) {
        setErrorMsg(res.error || 'Could not load WhatsApp attachment.');
        return;
      }
      if (downloadOnly) {
        window.open(res.signedUrl, '_blank', 'noopener,noreferrer');
      } else {
        setPreviewAttachment({
          key,
          fileName: att.file_name || 'whatsapp_attachment',
          mimeType: att.mime_type,
          signedUrl: res.signedUrl
        });
      }
    } finally {
      setLoadingAttKey(null);
    }
  };

  const handleSendReply = async (toPhone: string, partyName?: string) => {
    if (!replyText.trim()) return;
    setErrorMsg('');
    setSuccessMsg('');
    setSendingReply(true);
    try {
      const res = await sendWhatsappReply({
        orgId,
        orgSlug,
        toPhone,
        partyName,
        textBody: replyText.trim()
      });
      if (!res.success) {
        setErrorMsg(res.error || 'Could not send WhatsApp reply.');
      } else {
        setReplyText('');
        setReplyTargetPhone(null);
        setSuccessMsg(`Reply sent to ${toPhone}.`);
        await loadAll();
      }
    } finally {
      setSendingReply(false);
    }
  };

  const integration = statusData?.integration;
  const templates = integration?.metadata?.templates || [];
  const payment = integration?.metadata?.payment;

  return (
    <div className="liquid-glass rounded-xl p-4 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-xl grid place-items-center bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
            <MessageSquare className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-semibold text-white">WhatsApp Business Alerts (Meta Cloud API)</h3>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[rgba(77,124,255,0.14)] text-[#8db4ff] border border-[var(--p3-line2)]">
                Growth &amp; Enterprise
              </span>
              {statusData?.connected ? (
                <span className="p3-chip ok">
                  <CheckCircle2 className="w-3 h-3" /> Connected
                </span>
              ) : planAllowed ? (
                <span className="p3-chip pend">
                  <Phone className="w-3 h-3" /> Not Connected
                </span>
              ) : null}
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Connect your own WhatsApp Business number via Meta Embedded Signup to send vendor &amp; customer rejection alerts directly from your business identity.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!planAllowed ? (
            <span className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
              Requires Growth or Enterprise
            </span>
          ) : statusData?.connected ? (
            <button
              type="button"
              disabled={disconnecting}
              onClick={handleDisconnect}
              className="btn-secondary px-3.5 py-2 rounded-lg text-xs inline-flex items-center gap-1.5 text-rose-300"
            >
              {disconnecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Unplug className="w-3.5 h-3.5" />}
              Disconnect
            </button>
          ) : (
            <button
              type="button"
              disabled={connecting || loading || !config?.is_configured}
              onClick={handleConnect}
              className="glass-btn-primary px-4 py-2 rounded-lg text-xs inline-flex items-center gap-1.5"
            >
              {connecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plug className="w-3.5 h-3.5" />}
              {connecting ? 'Connecting WhatsApp…' : 'Connect WhatsApp Business'}
            </button>
          )}
        </div>
      </div>

      {!config?.is_configured && planAllowed && !loading && (
        <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <span>
            Server environment needs <code className="font-mono">WHATSAPP_META_APP_SECRET</code> (and{' '}
            <code className="font-mono">META_TOKEN_ENCRYPTION_KEY</code>) before Embedded Signup can exchange OAuth tokens.
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-2.5 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {statusData?.connected && integration && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
          {/* Connection Details & Billing */}
          <div className="p-3.5 rounded-xl bg-[var(--raised)] border border-[var(--line)] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-white flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-300" />
                {integration.verified_name || 'Verified WABA'}
              </span>
              <span className="font-mono text-xs text-cyan-300">{integration.phone_number || integration.phone_number_id}</span>
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-400">
              <div>
                <span className="block text-[10px] uppercase">WABA ID</span>
                <span className="font-mono text-slate-200">{integration.waba_id || '—'}</span>
              </div>
              <div>
                <span className="block text-[10px] uppercase">Phone Number ID</span>
                <span className="font-mono text-slate-200">{integration.phone_number_id || '—'}</span>
              </div>
            </div>

            <div className="pt-2 border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-[#8db4ff]" />
                <span>
                  Review: <strong className="uppercase">{payment?.account_review_status || 'unknown'}</strong>
                  {payment?.has_billing_activity ? ' · Billing active' : ''}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={checkingPay}
                  onClick={handleCheckPayment}
                  className="btn-secondary px-2 py-1 rounded text-[11px] inline-flex items-center gap-1"
                >
                  {checkingPay ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                  Billing Check
                </button>
                {payment?.billing_hub_url && (
                  <a
                    href={payment.billing_hub_url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-secondary px-2 py-1 rounded text-[11px] inline-flex items-center gap-1"
                  >
                    Meta Billing <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* Provisioned Templates */}
          <div className="p-3.5 rounded-xl bg-[var(--raised)] border border-[var(--line)] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-white">Meta Utility Templates ({templates.length})</span>
              <button
                type="button"
                disabled={syncingTpl}
                onClick={handleSyncTemplates}
                className="btn-secondary px-2.5 py-1 rounded text-[11px] inline-flex items-center gap-1"
              >
                {syncingTpl ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                Sync / Provision
              </button>
            </div>
            {templates.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                No templates synced yet. Click <strong>Sync / Provision</strong> to register <code className="font-mono">p3_audit_rejected</code>.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                {templates.map((t) => (
                  <div key={t.name} className="space-y-0.5 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-slate-200 truncate">{t.name}</span>
                      <span
                        title={t.error || t.reason || ''}
                        className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase shrink-0 ${templateBadgeClass(t.status)}`}
                      >
                        {t.status}
                      </span>
                    </div>
                    {(t.error || t.reason) && (
                      <p className="text-[10px] text-rose-300/90 break-words">
                        {t.error || t.reason}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Quick Test Send + Recent Delivery Activity */}
      {planAllowed && statusData?.connected && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-[var(--raised)] border border-[var(--line)] space-y-2">
            <p className="font-semibold text-white">
              Test WhatsApp Delivery ({integration?.phone_number || 'Connected WABA'})
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                placeholder="+9198XXXXXXXX"
                className="liquid-glass-input flex-1 min-w-[150px] rounded-lg px-2.5 py-1.5 font-mono"
              />
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={testUseTemplate}
                  onChange={(e) => setTestUseTemplate(e.target.checked)}
                  className="rounded border-slate-600"
                />
                Template
              </label>
              <button
                type="button"
                disabled={sendingTest || !testPhone.trim()}
                onClick={handleTestSend}
                className="btn-secondary px-3 py-1.5 rounded-lg inline-flex items-center gap-1"
              >
                {sendingTest ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                Send Test
              </button>
            </div>
            <p className="text-[10.5px] text-slate-400">
              Outside the 24-hour customer reply window, Meta requires an approved template (<code className="font-mono">p3_audit_rejected</code> / <code className="font-mono">p3_audit_status_update</code>).
            </p>
          </div>

          <div className="p-3 rounded-xl bg-[var(--raised)] border border-[var(--line)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-white">
                WhatsApp Replies, Docs &amp; Receipts ({statusData?.recent_messages?.length || 0})
              </p>
              <button
                type="button"
                onClick={loadAll}
                className="btn-secondary px-2 py-0.5 rounded text-[10.5px] inline-flex items-center gap-1"
              >
                <RefreshCw className="w-2.5 h-2.5" /> Refresh
              </button>
            </div>
            {!statusData?.recent_messages?.length ? (
              <p className="text-[11px] text-slate-400">No WhatsApp messages or replies logged for this workspace yet.</p>
            ) : (
              <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                {statusData.recent_messages.slice(0, 15).map((m) => {
                  const atts = Array.isArray(m.metadata?.attachments) ? m.metadata.attachments : [];
                  return (
                    <div
                      key={m.id}
                      className={`text-[11px] rounded-lg p-2 border space-y-1.5 ${
                        m.direction === 'inbound'
                          ? 'bg-emerald-500/[0.06] border-emerald-500/25'
                          : 'bg-black/20 border-[var(--line)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 truncate">
                          <span className="font-semibold text-white">{m.party_name || m.recipient_phone}</span>
                          {m.party_name && <span className="font-mono text-slate-400 ml-1.5">{m.recipient_phone}</span>}
                          <span className="text-slate-400 ml-1.5">· {m.direction === 'inbound' ? 'Inbound Reply' : 'Outbound'}</span>
                        </div>
                        <span
                          title={m.error_detail || m.provider_message_id || ''}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase shrink-0 ${
                            m.delivery_state === 'read' || m.delivery_state === 'delivered' || m.delivery_state === 'received'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : m.delivery_state === 'failed'
                                ? 'bg-rose-500/15 text-rose-300'
                                : 'bg-cyan-500/15 text-cyan-300'
                          }`}
                        >
                          {m.delivery_state}
                        </span>
                      </div>

                      {m.message_body && (
                        <p className="text-slate-200 whitespace-pre-wrap break-words text-[11px] leading-relaxed">
                          {m.message_body}
                        </p>
                      )}

                      {atts.length > 0 && (
                        <div className="space-y-1.5 pt-0.5">
                          {atts.map((att, idx) => {
                            const key = `${m.id}-${idx}`;
                            const isPreviewOpen = previewAttachment?.key === key;
                            return (
                              <div key={key} className="space-y-1.5">
                                <div className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-black/25 border border-[var(--line)]">
                                  <span className="inline-flex items-center gap-1.5 text-slate-200 truncate">
                                    <FileText className="w-3 h-3 text-cyan-300 shrink-0" />
                                    <span className="truncate">{att.file_name}</span>
                                  </span>
                                  {att.storage_path ? (
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        disabled={loadingAttKey === key}
                                        onClick={() => handleOpenAttachment(key, att, false)}
                                        className="btn-secondary px-2 py-0.5 rounded text-[10px] inline-flex items-center gap-1"
                                      >
                                        <Eye className="w-2.5 h-2.5" />
                                        {loadingAttKey === key ? 'Loading…' : isPreviewOpen ? 'Hide' : 'Preview'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenAttachment(key, att, true)}
                                        className="btn-secondary px-1.5 py-0.5 rounded text-[10px] inline-flex items-center"
                                        title="Download received document"
                                      >
                                        <Download className="w-2.5 h-2.5" />
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-[10px] text-rose-300 shrink-0">
                                      {att.download_error || 'Unavailable'}
                                    </span>
                                  )}
                                </div>
                                {isPreviewOpen && previewAttachment && (
                                  <AuditDocumentPreview
                                    fileName={previewAttachment.fileName}
                                    mimeType={previewAttachment.mimeType}
                                    previewUrl={previewAttachment.signedUrl}
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="flex items-center justify-between text-[10px] text-slate-500">
                        <span>{new Date(m.created_at).toLocaleString()}</span>
                        {m.direction === 'inbound' && (
                          <button
                            type="button"
                            onClick={() => {
                              setReplyTargetPhone(replyTargetPhone === m.recipient_phone ? null : m.recipient_phone);
                              setReplyText('');
                            }}
                            className="text-[#8db4ff] hover:underline font-medium"
                          >
                            {replyTargetPhone === m.recipient_phone ? 'Cancel reply' : 'Reply'}
                          </button>
                        )}
                      </div>

                      {replyTargetPhone === m.recipient_phone && m.direction === 'inbound' && (
                        <div className="flex items-center gap-1.5 pt-1">
                          <input
                            type="text"
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder={`Reply to ${m.recipient_phone} (within 24h window)...`}
                            className="liquid-glass-input flex-1 rounded px-2 py-1 text-[11px]"
                          />
                          <button
                            type="button"
                            disabled={sendingReply || !replyText.trim()}
                            onClick={() => handleSendReply(m.recipient_phone, m.party_name)}
                            className="glass-btn-primary px-2.5 py-1 rounded text-[11px] inline-flex items-center gap-1"
                          >
                            {sendingReply ? <Loader2 className="w-3 h-3 animate-spin" /> : <Send className="w-3 h-3" />}
                            Send
                          </button>
                        </div>
                      )}

                      {m.error_detail && (
                        <p className="text-[10px] text-rose-300/90 break-words mt-0.5">{m.error_detail}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
