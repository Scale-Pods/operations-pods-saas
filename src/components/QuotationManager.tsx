import React, { useState } from 'react';
import { FileText, Send, MessageSquare, Mail, Eye } from 'lucide-react';
import { Quotation } from '../types';

interface QuotationManagerProps {
  quotations: Quotation[];
  onAcceptQuote: (
    id: string,
    poReference?: string
  ) => Promise<{ success: boolean; error?: string }>;
  onSendQuote: (
    id: string,
    channel: 'whatsapp' | 'email' | 'both'
  ) => Promise<{ success: boolean; deliveryStatus?: string; error?: string }>;
}

function formatMoney(amount: number, currency?: string): string {
  const code = currency?.trim();
  return code ? `${code} ${amount.toLocaleString()}` : amount.toLocaleString();
}

export const QuotationManager: React.FC<QuotationManagerProps> = ({
  quotations,
  onAcceptQuote,
  onSendQuote
}) => {
  const [selectedQuote, setSelectedQuote] = useState<Quotation | null>(null);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [poReference, setPoReference] = useState<string>('');
  const [acceptLoading, setAcceptLoading] = useState<boolean>(false);
  const [acceptError, setAcceptError] = useState<string | null>(null);
  const [sendStates, setSendStates] = useState<
    Record<string, { status: 'idle' | 'sending' | 'sent' | 'failed'; deliveryStatus?: string; error?: string }>
  >({});

  const activeQuote = selectedQuote
    ? quotations.find(q => q.id === selectedQuote.id) || selectedQuote
    : null;

  const handleConfirmAccept = async (quoteId: string) => {
    if (acceptLoading) return;
    setAcceptLoading(true);
    setAcceptError(null);
    try {
      const res = await onAcceptQuote(quoteId, poReference.trim() || undefined);
      if (!res.success) {
        setAcceptError(res.error || 'Failed to accept quotation.');
        return;
      }
      setAcceptingId(null);
      setPoReference('');
    } catch (err: any) {
      setAcceptError(err?.message || 'Failed to accept quotation.');
    } finally {
      setAcceptLoading(false);
    }
  };

  const handleResend = async (quote: Quotation) => {
    setSendStates(prev => ({ ...prev, [quote.id]: { status: 'sending' } }));
    try {
      const res = await onSendQuote(quote.id, 'whatsapp');
      if (!res.success) {
        setSendStates(prev => ({
          ...prev,
          [quote.id]: { status: 'failed', error: res.error || 'Failed to send quotation.' }
        }));
        return;
      }
      setSendStates(prev => ({
        ...prev,
        [quote.id]: { status: 'sent', deliveryStatus: res.deliveryStatus }
      }));
    } catch (err: any) {
      setSendStates(prev => ({
        ...prev,
        [quote.id]: { status: 'failed', error: err?.message || 'Failed to send quotation.' }
      }));
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="p-5 rounded-2xl liquid-glass border border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h3 className="section-title flex items-center gap-2">
            <FileText className="w-5 h-5 text-cyan-400" />
            <span>Commercial CRR Quotations</span>
          </h3>
          <p className="helper-text mt-0.5">
            Auto-built from salesperson rate inputs &amp; standard terms, delivered over WhatsApp &amp; Email
          </p>
        </div>
      </div>

      {/* Empty State */}
      {quotations.length === 0 ? (
        <div className="empty-state space-y-2">
          <p className="text-sm font-semibold text-white">No quotes yet — create your first quote</p>
          <p className="helper-text max-w-md mx-auto">
            When a customer captures interest in Reorder Pipeline, click &ldquo;Input Rate &amp; Issue Quote&rdquo; to generate and track a commercial quotation here.
          </p>
        </div>
      ) : (
      /* Quotations List */
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {quotations.map(quote => (
          <div 
            key={quote.id}
            className="p-5 rounded-2xl liquid-glass-card border border-white/10 space-y-3 flex flex-col justify-between"
          >
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-cyan-300 px-2.5 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30">
                  {quote.quoteNumber}
                </span>
                <span className={`badge uppercase tracking-wider ${
                  quote.status === 'accepted' 
                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                    : quote.status === 'delivered'
                    ? 'bg-purple-500/15 text-purple-300 border-purple-500/30'
                    : quote.status === 'expired'
                    ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                    : 'bg-white/10 text-slate-300 border-white/20'
                }`}>
                  {quote.status}
                </span>
              </div>

              <div>
                <h4 className="text-sm font-bold text-white">{quote.customerName}</h4>
                <span className="text-xs text-slate-400">Attn: {quote.contactPerson} • Rep: {quote.salesRep}</span>
              </div>

              {/* Items summary */}
              <div className="p-3 rounded-xl bg-black/20 border border-white/5 space-y-1.5">
                {quote.items.map((item, idx) => (
                  <div key={idx} className="flex justify-between gap-2 text-xs text-slate-300">
                    <span className="truncate max-w-[200px]">{item.description}</span>
                    <span className="font-semibold tabular-nums">{item.quantity} {item.unit} @ {formatMoney(item.rate, quote.currency)}</span>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-slate-400">Total with Taxes:</span>
                <span className="font-black text-sm text-emerald-400 tabular-nums">{formatMoney(quote.total, quote.currency)}</span>
              </div>
            </div>

            {/* Footer controls */}
            <div className="pt-3 border-t border-white/10 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-slate-400 text-xs">
                  {quote.channelDelivered === 'whatsapp' || quote.channelDelivered === 'both' ? (
                    <MessageSquare className="w-3.5 h-3.5 text-emerald-400" />
                  ) : null}
                  {quote.channelDelivered === 'email' || quote.channelDelivered === 'both' ? (
                    <Mail className="w-3.5 h-3.5 text-cyan-400" />
                  ) : null}
                  <span>Valid until {quote.validUntil}</span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setSelectedQuote(quote)}
                    className="btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
                  >
                    <Eye className="w-3.5 h-3.5 text-cyan-400" />
                    <span>View</span>
                  </button>
                  {quote.status === 'delivered' && (
                    <button
                      onClick={() => {
                        setAcceptingId(quote.id);
                        setPoReference('');
                        setAcceptError(null);
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30 transition-colors"
                    >
                      Mark Accepted
                    </button>
                  )}
                </div>
              </div>

              {acceptingId === quote.id && quote.status === 'delivered' && (
                <div className="p-3 rounded-xl bg-black/30 border border-emerald-500/30 space-y-2">
                  <label className="block text-xs font-semibold text-slate-300">
                    Purchase Order Reference
                  </label>
                  <input
                    type="text"
                    value={poReference}
                    onChange={(e) => setPoReference(e.target.value)}
                    placeholder="e.g., PO-2026-0412 (optional)"
                    className="w-full min-h-[36px] px-3 py-1.5 rounded-lg liquid-glass-input text-xs"
                  />
                  <p className="helper-text">Optional buyer PO number for your order confirmation log.</p>
                  {acceptError && (
                    <p className="text-xs text-rose-400">{acceptError}</p>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAcceptingId(null);
                        setAcceptError(null);
                      }}
                      className="btn-ghost min-h-[36px] px-3 py-1.5 text-xs"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirmAccept(quote.id)}
                      disabled={acceptLoading}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {acceptLoading ? 'Confirming...' : 'Confirm'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
      )}

      {/* Quote Preview Modal */}
      {activeQuote && (
        <div
          onClick={() => setSelectedQuote(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="quote-preview-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl liquid-glass rounded-2xl border border-white/20 overflow-hidden shadow-glass-lg text-slate-200 text-xs flex flex-col max-h-[85vh]"
          >
            <div className="h-1.5 w-full bg-gradient-to-r from-cyan-400 via-blue-500 to-purple-600" />
            <div className="px-6 py-4 border-b border-white/10 flex justify-between items-center bg-white/[0.02]">
              <div>
                <span className="text-cyan-400 font-mono font-bold text-sm">{activeQuote.quoteNumber}</span>
                <h3 id="quote-preview-title" className="text-base font-bold text-white">{activeQuote.customerName}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedQuote(null)}
                aria-label="Close quote preview"
                className="min-w-[40px] min-h-[40px] p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors flex items-center justify-center text-sm font-bold"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="space-y-1.5">
                <p>Prepared by: <strong>{activeQuote.salesRep}</strong> on {activeQuote.createdAt}</p>
                <p>Valid through: <strong>{activeQuote.validUntil}</strong></p>
                {(activeQuote.acceptedAt || activeQuote.acceptedBy) && (
                  <p className="text-emerald-300">
                    Accepted{activeQuote.acceptedBy ? ` by ${activeQuote.acceptedBy}` : ''}{activeQuote.acceptedAt ? ` on ${activeQuote.acceptedAt}` : ''}
                    {activeQuote.poReference ? ` (PO: ${activeQuote.poReference})` : ''}
                  </p>
                )}
                {(sendStates[activeQuote.id]?.deliveryStatus || activeQuote.deliveryStatus) && (
                  <p className="text-cyan-300">
                    Delivery Status: <strong>{sendStates[activeQuote.id]?.deliveryStatus || activeQuote.deliveryStatus}</strong>
                  </p>
                )}
                {sendStates[activeQuote.id]?.error && (
                  <p className="text-rose-400">{sendStates[activeQuote.id]?.error}</p>
                )}
              </div>

              <div className="border border-white/10 rounded-xl overflow-hidden">
                <table className="w-full text-left text-xs glass-table-sticky">
                  <thead className="bg-[var(--surface)] border-b border-white/10 text-slate-300">
                    <tr>
                      <th className="p-3">Description</th>
                      <th className="p-3 text-right">Qty</th>
                      <th className="p-3 text-right">Rate</th>
                      <th className="p-3 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {activeQuote.items.map((item, idx) => (
                      <tr key={idx} className="hover:bg-white/[0.04]">
                        <td className="p-3">{item.description}</td>
                        <td className="p-3 text-right tabular-nums">{item.quantity} {item.unit}</td>
                        <td className="p-3 text-right tabular-nums">{formatMoney(item.rate, activeQuote.currency)}</td>
                        <td className="p-3 text-right tabular-nums font-semibold">{formatMoney(item.amount, activeQuote.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-1 text-right text-xs pt-1 tabular-nums">
                <div>Subtotal: <strong>{formatMoney(activeQuote.subtotal, activeQuote.currency)}</strong></div>
                <div>Tax: <strong>{formatMoney(activeQuote.tax, activeQuote.currency)}</strong></div>
                <div className="text-sm font-bold text-emerald-400">Total: {formatMoney(activeQuote.total, activeQuote.currency)}</div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-white/10 bg-[var(--raised)] flex justify-end gap-2">
              <button
                onClick={() => setSelectedQuote(null)}
                className="btn-secondary min-h-[40px] px-4 py-2 text-xs"
              >
                Close
              </button>
              {activeQuote.status !== 'expired' && (
                <button
                  onClick={() => handleResend(activeQuote)}
                  disabled={sendStates[activeQuote.id]?.status === 'sending'}
                  className="min-h-[40px] px-4 py-2 rounded-xl glass-btn-primary text-xs flex items-center gap-1.5 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {sendStates[activeQuote.id]?.status === 'sending'
                      ? 'Sending...'
                      : sendStates[activeQuote.id]?.status === 'sent'
                      ? 'Sent'
                      : sendStates[activeQuote.id]?.status === 'failed'
                      ? 'Send Failed (Retry)'
                      : 'Resend via WhatsApp'}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
