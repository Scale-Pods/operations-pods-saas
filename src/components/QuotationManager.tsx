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
      <div className="p-4 rounded-2xl liquid-glass border border-white/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <FileText className="w-5 h-5 text-cyan-400" />
            <span>Commercial CRR Quotations</span>
          </h2>
          <p className="text-xs text-slate-400">
            Auto-built from salesperson rate inputs & standard terms, delivered over WhatsApp & Email
          </p>
        </div>
      </div>

      {/* Quotations List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {quotations.map(quote => (
          <div 
            key={quote.id}
            className="p-5 rounded-2xl liquid-glass-card border border-white/10 space-y-3 flex flex-col justify-between"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-cyan-300 px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/30">
                  {quote.quoteNumber}
                </span>
                <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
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
                <h3 className="text-sm font-bold text-white">{quote.customerName}</h3>
                <span className="text-xs text-slate-400">Attn: {quote.contactPerson} • Rep: {quote.salesRep}</span>
              </div>

              {/* Items summary */}
              <div className="p-2.5 rounded-xl bg-black/20 border border-white/5 space-y-1">
                {quote.items.map((item, idx) => (
                  <div key={idx} className="flex justify-between text-xs text-slate-300">
                    <span className="truncate max-w-[200px]">{item.description}</span>
                    <span className="font-semibold">{item.quantity} {item.unit} @ {formatMoney(item.rate, quote.currency)}</span>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-slate-400">Total with Taxes:</span>
                <span className="font-black text-sm text-emerald-400">{formatMoney(quote.total, quote.currency)}</span>
              </div>
            </div>

            {/* Footer controls */}
            <div className="pt-3 border-t border-white/10 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-slate-400 text-[11px]">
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
                    className="px-2.5 py-1 rounded-lg text-xs font-medium liquid-glass-interactive text-slate-300 flex items-center gap-1"
                  >
                    <Eye className="w-3 h-3 text-cyan-400" />
                    <span>View</span>
                  </button>
                  {quote.status === 'delivered' && (
                    <button
                      onClick={() => {
                        setAcceptingId(quote.id);
                        setPoReference('');
                        setAcceptError(null);
                      }}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30"
                    >
                      Mark Accepted
                    </button>
                  )}
                </div>
              </div>

              {acceptingId === quote.id && quote.status === 'delivered' && (
                <div className="p-2.5 rounded-xl bg-black/30 border border-emerald-500/30 space-y-2">
                  <input
                    type="text"
                    value={poReference}
                    onChange={(e) => setPoReference(e.target.value)}
                    placeholder="PO Reference (optional)"
                    className="w-full px-2.5 py-1.5 rounded-lg liquid-glass-input text-xs"
                  />
                  {acceptError && (
                    <p className="text-[11px] text-rose-400">{acceptError}</p>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAcceptingId(null);
                        setAcceptError(null);
                      }}
                      className="px-2.5 py-1 rounded-lg text-[11px] text-slate-300 hover:text-white bg-white/5"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirmAccept(quote.id)}
                      disabled={acceptLoading}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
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

      {/* Quote Preview Modal */}
      {activeQuote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
          <div className="w-full max-w-xl liquid-glass rounded-2xl border border-white/20 p-6 space-y-4 shadow-glass-lg text-slate-200 text-xs">
            <div className="flex justify-between items-center border-b border-white/10 pb-3">
              <div>
                <span className="text-cyan-400 font-mono font-bold text-sm">{activeQuote.quoteNumber}</span>
                <h3 className="text-base font-bold text-white">{activeQuote.customerName}</h3>
              </div>
              <button onClick={() => setSelectedQuote(null)} className="text-slate-400 hover:text-white text-sm font-bold">
                ✕
              </button>
            </div>

            <div className="space-y-2">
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
              <table className="w-full text-left text-xs">
                <thead className="bg-white/5 border-b border-white/10">
                  <tr>
                    <th className="p-2">Description</th>
                    <th className="p-2 text-right">Qty</th>
                    <th className="p-2 text-right">Rate</th>
                    <th className="p-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {activeQuote.items.map((item, idx) => (
                    <tr key={idx}>
                      <td className="p-2">{item.description}</td>
                      <td className="p-2 text-right">{item.quantity} {item.unit}</td>
                      <td className="p-2 text-right">{formatMoney(item.rate, activeQuote.currency)}</td>
                      <td className="p-2 text-right">{formatMoney(item.amount, activeQuote.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-1 text-right text-xs pt-1">
              <div>Subtotal: <strong>{formatMoney(activeQuote.subtotal, activeQuote.currency)}</strong></div>
              <div>Tax: <strong>{formatMoney(activeQuote.tax, activeQuote.currency)}</strong></div>
              <div className="text-sm font-bold text-emerald-400">Total: {formatMoney(activeQuote.total, activeQuote.currency)}</div>
            </div>

            <div className="pt-3 border-t border-white/10 flex justify-end gap-2">
              <button
                onClick={() => setSelectedQuote(null)}
                className="px-4 py-2 rounded-xl liquid-glass-interactive text-slate-300"
              >
                Close
              </button>
              {activeQuote.status !== 'expired' && (
                <button
                  onClick={() => handleResend(activeQuote)}
                  disabled={sendStates[activeQuote.id]?.status === 'sending'}
                  className="px-4 py-2 rounded-xl glass-btn-primary flex items-center gap-1.5 disabled:opacity-50"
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
