import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Clock,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  formatIgError,
  hideIgMessage,
  IgApiError,
  IgConversation,
  IgMessage,
  listIgConversations,
  listIgMessages,
  sendIgMessage,
} from '../../lib/igApi';

interface P2InstagramInboxDrawerProps {
  open: boolean;
  onClose: () => void;
  organisationId: string;
}

interface PendingOutbound {
  clientRequestId: string;
  text: string;
  status: 'sending' | 'sent' | 'failed' | 'unknown';
  error?: string;
}

const MAX_BYTES = 1000;
const encoder = new TextEncoder();

function getByteLength(text: string): number {
  return encoder.encode(text).length;
}

function getParticipantDisplayName(conv: IgConversation): string {
  if (conv.participant_name?.trim()) return conv.participant_name.trim();
  if (conv.participant_username?.trim()) return `@${conv.participant_username.trim().replace(/^@/, '')}`;
  return 'Instagram user';
}

function formatWindowRemaining(expiresAt?: string | null): { open: boolean; label: string } {
  if (!expiresAt) return { open: true, label: '24h window active' };
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (diffMs <= 0) return { open: false, label: '24h window closed' };
  const hours = Math.floor(diffMs / 3_600_000);
  const mins = Math.floor((diffMs % 3_600_000) / 60_000);
  return { open: true, label: `${hours}h ${mins}m left` };
}

export const P2InstagramInboxDrawer: React.FC<P2InstagramInboxDrawerProps> = ({
  open,
  onClose,
  organisationId,
}) => {
  const [conversations, setConversations] = useState<IgConversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messages, setMessages] = useState<IgMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loadingConvs, setLoadingConvs] = useState(false);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingOutbound | null>(null);
  const [confirmHideId, setConfirmHideId] = useState<string | null>(null);
  const [hidingId, setHidingId] = useState<string | null>(null);
  const [isComposing, setIsComposing] = useState(false);

  const orgRef = useRef(organisationId);
  const selectedIdRef = useRef(selectedId);
  const pollingRef = useRef(false);
  const threadScrollRef = useRef<HTMLDivElement | null>(null);

  orgRef.current = organisationId;
  selectedIdRef.current = selectedId;

  // Reset state on organisation switch
  useEffect(() => {
    setConversations([]);
    setSelectedId(null);
    setMessages([]);
    setDraft('');
    setPending(null);
    setError(null);
    setConfirmHideId(null);
  }, [organisationId]);

  const loadConversations = useCallback(
    async (silent = false) => {
      const targetOrg = orgRef.current;
      if (!targetOrg) return;
      if (!silent) setLoadingConvs(true);
      try {
        const res = await listIgConversations(targetOrg);
        if (orgRef.current !== targetOrg) return;
        setConversations(res.conversations);
        setError(null);
      } catch (err) {
        if (orgRef.current !== targetOrg) return;
        if (!silent) setError(formatIgError(err));
      } finally {
        if (!silent) setLoadingConvs(false);
      }
    },
    []
  );

  const loadMessages = useCallback(
    async (convId: string, silent = false) => {
      const targetOrg = orgRef.current;
      if (!targetOrg || !convId) return;
      if (!silent) setLoadingMsgs(true);
      try {
        const res = await listIgMessages(targetOrg, convId);
        if (orgRef.current !== targetOrg || selectedIdRef.current !== convId) return;
        setMessages(res.messages);
      } catch (err) {
        if (orgRef.current !== targetOrg) return;
        if (!silent) setError(formatIgError(err));
      } finally {
        if (!silent) setLoadingMsgs(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!open) return;
    loadConversations(false);
  }, [open, organisationId, loadConversations]);

  useEffect(() => {
    if (!open || !selectedId) return;
    loadMessages(selectedId, false);
  }, [open, selectedId, loadMessages]);

  // 5s polling only while open and tab visible, never overlapping
  useEffect(() => {
    if (!open) return;
    const tick = async () => {
      if (document.visibilityState !== 'visible' || pollingRef.current) return;
      pollingRef.current = true;
      try {
        await loadConversations(true);
        if (selectedIdRef.current) {
          await loadMessages(selectedIdRef.current, true);
        }
      } finally {
        pollingRef.current = false;
      }
    };

    const interval = window.setInterval(tick, 5000);
    return () => window.clearInterval(interval);
  }, [open, loadConversations, loadMessages]);

  const selectedConv = useMemo(
    () => conversations.find((c) => c.id === selectedId) || null,
    [conversations, selectedId]
  );

  const windowStatus = useMemo(
    () => formatWindowRemaining(selectedConv?.window_expires_at),
    [selectedConv?.window_expires_at]
  );

  const byteCount = useMemo(() => getByteLength(draft), [draft]);
  const isTooLong = byteCount > MAX_BYTES;
  const isSending = pending?.status === 'sending';
  const canSend =
    Boolean(selectedId) &&
    draft.trim().length > 0 &&
    !isTooLong &&
    !isSending &&
    windowStatus.open;

  const executeSend = async (textToSend: string, requestId: string) => {
    if (!selectedId) return;
    const targetOrg = orgRef.current;
    const targetConv = selectedId;
    setPending({ clientRequestId: requestId, text: textToSend, status: 'sending' });
    setError(null);

    try {
      await sendIgMessage(targetOrg, targetConv, textToSend, requestId);
      if (orgRef.current !== targetOrg) return;
      setPending({ clientRequestId: requestId, text: textToSend, status: 'sent' });
      setDraft('');
      await loadMessages(targetConv, true);
      setPending(null);
    } catch (err) {
      if (orgRef.current !== targetOrg) return;
      if (err instanceof IgApiError && err.code === 'unknown') {
        setPending({
          clientRequestId: requestId,
          text: textToSend,
          status: 'unknown',
          error: 'Check Instagram before resending',
        });
      } else {
        setPending({
          clientRequestId: requestId,
          text: textToSend,
          status: 'failed',
          error: formatIgError(err),
        });
      }
    }
  };

  const handleSend = () => {
    if (!canSend) return;
    const requestId =
      pending?.status === 'failed' && pending.text === draft
        ? crypto.randomUUID()
        : pending?.clientRequestId || crypto.randomUUID();
    executeSend(draft, requestId);
  };

  const handleRetrySameAttempt = () => {
    if (!pending || pending.status !== 'failed') return;
    // Retry failed attempt with a new id as specified
    executeSend(pending.text, crypto.randomUUID());
  };

  const handleHideMessage = async (messageId: string) => {
    const targetOrg = orgRef.current;
    setHidingId(messageId);
    try {
      await hideIgMessage(targetOrg, messageId);
      if (orgRef.current !== targetOrg) return;
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
      setConfirmHideId(null);
    } catch (err) {
      setError(formatIgError(err));
    } finally {
      setHidingId(null);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/70 backdrop-blur-sm">
      <div className="w-full max-w-4xl h-full bg-slate-950 border-l border-white/10 shadow-2xl flex flex-col text-white">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-2">
            {selectedId && (
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="md:hidden p-1.5 rounded-lg text-slate-300 hover:bg-white/10"
                aria-label="Back to conversations"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h2 className="text-sm font-semibold text-white">Instagram Inbox</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => loadConversations(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              title="Refresh"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
              aria-label="Close inbox"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {error && (
          <div className="mx-4 mt-3 flex items-center gap-2 rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-200">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 flex">
          {/* Conversation list */}
          <div
            className={`${
              selectedId ? 'hidden md:flex' : 'flex'
            } w-full md:w-72 border-r border-white/10 flex-col min-h-0 bg-slate-900/40`}
          >
            <div className="flex-1 overflow-y-auto divide-y divide-white/5">
              {loadingConvs && conversations.length === 0 ? (
                <div className="p-4 flex items-center gap-2 text-xs text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Loading conversations...</span>
                </div>
              ) : conversations.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-400">
                  No Instagram conversations yet.
                </div>
              ) : (
                conversations.map((conv) => (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setSelectedId(conv.id)}
                    className={`w-full text-left px-4 py-3 hover:bg-white/5 transition-colors ${
                      selectedId === conv.id ? 'bg-white/10' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white truncate">
                        {getParticipantDisplayName(conv)}
                      </span>
                      {conv.last_message_at && (
                        <span className="text-[10px] text-slate-400 shrink-0">
                          {new Date(conv.last_message_at).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 truncate mt-0.5">
                      {conv.last_message_text || 'No messages'}
                    </p>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Thread */}
          <div
            className={`${
              selectedId ? 'flex' : 'hidden md:flex'
            } flex-1 flex-col min-h-0 bg-slate-950`}
          >
            {!selectedConv ? (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
                Select a conversation to view messages
              </div>
            ) : (
              <>
                <div className="px-4 py-2.5 bg-slate-900/60 border-b border-white/10 flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">
                    {getParticipantDisplayName(selectedConv)}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full border ${
                      windowStatus.open
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                        : 'bg-rose-500/20 text-rose-300 border-rose-400/30'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    {windowStatus.label}
                  </span>
                </div>

                <div ref={threadScrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
                  {loadingMsgs && messages.length === 0 ? (
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Loading messages...</span>
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const isOutbound = msg.direction === 'outbound';
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isOutbound ? 'items-end' : 'items-start'}`}
                        >
                          <div
                            className={`max-w-[80%] rounded-xl px-3.5 py-2 text-xs shadow-sm ${
                              isOutbound
                                ? 'bg-blue-600 text-white'
                                : 'bg-slate-900 text-slate-100 border border-white/10'
                            }`}
                          >
                            {msg.unsent ? (
                              <span className="italic opacity-75">This message was unsent</span>
                            ) : (
                              <>
                                {msg.text && <p className="whitespace-pre-wrap break-words">{msg.text}</p>}
                                {Array.isArray(msg.attachments) &&
                                  msg.attachments.map((att, idx) =>
                                    att?.url && att.url.startsWith('https://') ? (
                                      <a
                                        key={idx}
                                        href={att.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="block mt-1 underline text-[11px]"
                                      >
                                        View attachment
                                      </a>
                                    ) : (
                                      <span key={idx} className="block mt-1 text-[11px] opacity-75">
                                        [Unsupported attachment]
                                      </span>
                                    )
                                  )}
                              </>
                            )}
                          </div>

                          <div className="flex items-center gap-2 mt-1 px-1">
                            <span className="text-[10px] text-slate-400">
                              {new Date(msg.created_at).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>

                            {confirmHideId === msg.id ? (
                              <span className="inline-flex items-center gap-1.5 text-[10px] text-amber-700">
                                <span>Delete from inbox? (Does not delete from Instagram)</span>
                                <button
                                  type="button"
                                  disabled={hidingId === msg.id}
                                  onClick={() => handleHideMessage(msg.id)}
                                  className="text-red-600 font-semibold hover:underline"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmHideId(null)}
                                  className="text-slate-500 hover:underline"
                                >
                                  Cancel
                                </button>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmHideId(msg.id)}
                                className="text-slate-400 hover:text-red-600"
                                title="Delete from inbox"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Pending / Failed / Unknown banner */}
                {pending && pending.status !== 'sent' && (
                  <div className="mx-4 mb-2 px-3 py-2 rounded-xl bg-slate-900 border border-white/10 flex items-center justify-between text-xs">
                    <span
                      className={
                        pending.status === 'failed' || pending.status === 'unknown'
                          ? 'text-rose-300'
                          : 'text-slate-300'
                      }
                    >
                      {pending.status === 'sending' && 'Sending...'}
                      {pending.status === 'failed' && (pending.error || 'Failed to send.')}
                      {pending.status === 'unknown' && 'Check Instagram before resending'}
                    </span>
                    {pending.status === 'failed' && (
                      <button
                        type="button"
                        onClick={handleRetrySameAttempt}
                        className="inline-flex items-center gap-1 text-blue-400 font-medium hover:underline"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Retry
                      </button>
                    )}
                  </div>
                )}

                {/* Composer */}
                <div className="p-3 bg-slate-900/60 border-t border-white/10 space-y-2">
                  <textarea
                    rows={2}
                    value={draft}
                    disabled={!windowStatus.open}
                    onChange={(e) => setDraft(e.target.value)}
                    onCompositionStart={() => setIsComposing(true)}
                    onCompositionEnd={() => setIsComposing(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey && !isComposing) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder={
                      windowStatus.open
                        ? 'Write an Instagram reply...'
                        : '24-hour messaging window is closed'
                    }
                    className="w-full resize-none rounded-xl bg-slate-900/70 border border-white/15 px-3 py-2 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-blue-400 disabled:opacity-50"
                  />
                  <div className="flex items-center justify-between">
                    <span className={`text-[11px] ${isTooLong ? 'text-rose-400 font-medium' : 'text-slate-400'}`}>
                      {byteCount} / {MAX_BYTES} bytes
                    </span>
                    <button
                      type="button"
                      disabled={!canSend}
                      onClick={handleSend}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-400 hover:to-indigo-500 text-white disabled:opacity-50"
                    >
                      {isSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                      Send
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
