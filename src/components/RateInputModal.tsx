import React, { useState, useEffect } from 'react';
import { X, Send, Calendar, Truck, MessageSquare } from 'lucide-react';
import { ReorderCycleItem } from '../types';

interface RateInputModalProps {
  item: ReorderCycleItem | null;
  isOpen: boolean;
  onClose: () => void;
  currency?: string;
  onSubmitRate: (
    id: string,
    confirmedRate: number,
    validityDays: number,
    channel: 'whatsapp' | 'email' | 'both'
  ) => Promise<{ success: boolean; error?: string } | void>;
}

function getCurrencyCode(raw?: string): string {
  if (!raw) return '';
  const match = raw.trim().match(/\b([A-Za-z]{3})\b/);
  return match ? match[1].toUpperCase() : raw.trim();
}

export const RateInputModal: React.FC<RateInputModalProps> = ({
  item,
  isOpen,
  onClose,
  currency,
  onSubmitRate
}) => {
  const [unitRate, setUnitRate] = useState<number>(item?.suggestedUnitRate || 0);
  const [validityDays, setValidityDays] = useState<number>(item?.quoteValidityDays || 7);
  const [deliveryDays, setDeliveryDays] = useState<string>('3-5 Business Days');
  const [selectedChannel, setSelectedChannel] = useState<'whatsapp' | 'email' | 'both'>('whatsapp');
  const [paymentTerms, setPaymentTerms] = useState<string>('Net 30 days against LC / Weighbridge slip');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (item) {
      setUnitRate(item.suggestedUnitRate || 0);
      setValidityDays(item.quoteValidityDays || 7);
      setSubmitError(null);
    }
  }, [item]);

  if (!isOpen || !item) return null;

  const displayCurrency = getCurrencyCode(item.currency || currency);
  const quantityUnit = item.quantityUnit || 'units';
  const parsedLastQty = parseFloat(item.lastOrderQuantity);
  const resolvedQuantity =
    item.predictedOrderQuantity && item.predictedOrderQuantity > 0
      ? item.predictedOrderQuantity
      : Number.isFinite(parsedLastQty) && parsedLastQty > 0
      ? parsedLastQty
      : null;

  const subtotal = resolvedQuantity !== null ? unitRate * resolvedQuantity : null;

  const handleConfirm = async () => {
    if (resolvedQuantity === null || isSubmitting || unitRate <= 0) return;
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const res = await onSubmitRate(item.id, unitRate, validityDays, selectedChannel);
      if (res && !res.success) {
        setSubmitError(res.error || 'Failed to issue quotation.');
        return;
      }
      onClose();
    } catch (err: any) {
      setSubmitError(err?.message || 'Failed to issue quotation.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rate-modal-title"
        className="relative w-full max-w-2xl liquid-glass rounded-2xl border border-white/20 shadow-glass-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200"
      >
        
        {/* Top accent */}
        <div className="h-1.5 w-full bg-gradient-to-r from-amber-400 via-orange-500 to-cyan-400" />

        {/* Header */}
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-white/[0.02]">
          <div>
            <div className="flex items-center gap-2">
              <span className="badge bg-amber-500/20 text-amber-300 border-amber-500/30 uppercase tracking-wider">
                Salesperson Rate Input
              </span>
              <h2 id="rate-modal-title" className="text-base font-bold text-white">Issue Commercial CRR Quotation</h2>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Customer: <span className="text-white font-medium">{item.customerName}</span> ({item.contactPerson})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close rate input modal"
            className="min-w-[40px] min-h-[40px] p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto text-slate-200 text-xs">
          
          {/* Customer Interest Summary */}
          <div className="p-3.5 rounded-xl liquid-glass-card border border-cyan-500/20 bg-cyan-500/5">
            <span className="text-xs font-bold text-cyan-300 uppercase tracking-wider block mb-1">
              Interest Captured via CRR Outreach
            </span>
            <p className="text-slate-300">
              {item.interestCapturedNote || 'Buyer signaled intent to reorder during automated touchpoint.'}
            </p>
            <div className="mt-2 pt-2 border-t border-white/10 flex flex-wrap gap-4 text-xs text-slate-400">
              <span>Product: <strong className="text-white">{item.productPreference}</strong></span>
              <span>Last Order: <strong className="text-white">{item.lastOrderQuantity}</strong> on {item.lastOrderDate}</span>
              <span>Sales Owner: <strong className="text-white">{item.salesRep}</strong></span>
            </div>
          </div>

          {/* Form Fields: Rate, Timeline, Validity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-slate-300 font-semibold mb-1">
                Confirmed Spot Unit Rate ({displayCurrency ? `${displayCurrency} / ` : 'per '}{quantityUnit}) *
              </label>
              <div className="relative">
                {displayCurrency && (
                  <span className="absolute left-3 top-2.5 text-slate-400 font-bold text-xs">{displayCurrency}</span>
                )}
                <input
                  type="number"
                  value={unitRate || ''}
                  min={0}
                  placeholder="Enter rate"
                  onChange={(e) => setUnitRate(Number(e.target.value))}
                  className={`w-full min-h-[40px] ${displayCurrency ? 'pl-12' : 'pl-3'} pr-3 py-2 rounded-xl liquid-glass-input font-bold text-white text-sm`}
                />
              </div>
              <span className="helper-text mt-1 block">
                {item.suggestedUnitRate
                  ? `Recent price from order history: ${displayCurrency ? `${displayCurrency} ` : ''}${item.suggestedUnitRate.toLocaleString()}`
                  : 'No price in your order history. Enter the rate to quote.'}
              </span>
            </div>

            <div>
              <label className="block text-slate-300 font-semibold mb-1">
                Quotation Price Validity (Days) *
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="number"
                  min={1}
                  max={30}
                  value={validityDays}
                  onChange={(e) => setValidityDays(Number(e.target.value))}
                  className="w-full pl-9 pr-3 py-2 rounded-xl liquid-glass-input text-xs"
                />
              </div>
              <span className="text-[10px] text-slate-400 mt-1 block">
                Price locked for {validityDays} days from delivery
              </span>
            </div>

            <div>
              <label className="block text-slate-300 font-semibold mb-1">
                Estimated Delivery Timeline
              </label>
              <div className="relative">
                <Truck className="w-4 h-4 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  value={deliveryDays}
                  onChange={(e) => setDeliveryDays(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 rounded-xl liquid-glass-input text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-slate-300 font-semibold mb-1">
                Dispatch Outreach Channel
              </label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedChannel('whatsapp')}
                  className={`flex-1 py-2 px-2 rounded-xl text-[11px] font-semibold border flex items-center justify-center gap-1 transition-all ${
                    selectedChannel === 'whatsapp'
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                      : 'bg-white/5 text-slate-400 border-white/10'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  WhatsApp
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedChannel('both')}
                  className={`flex-1 py-2 px-2 rounded-xl text-[11px] font-semibold border flex items-center justify-center gap-1 transition-all ${
                    selectedChannel === 'both'
                      ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/50'
                      : 'bg-white/5 text-slate-400 border-white/10'
                  }`}
                >
                  WhatsApp + Email
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-slate-300 font-semibold mb-1">
              Payment & Commercial Terms
            </label>
            <input
              type="text"
              value={paymentTerms}
              onChange={(e) => setPaymentTerms(e.target.value)}
              className="w-full px-3 py-2 rounded-xl liquid-glass-input text-xs"
            />
          </div>

          {/* Quotation Calculation Preview */}
          <div className="p-3.5 rounded-xl liquid-glass-card border border-white/15 bg-white/[0.02] space-y-1.5">
            <div className="flex justify-between text-slate-400">
              <span>Estimated Order Quantity:</span>
              <span className="text-white font-medium">
                {resolvedQuantity !== null ? `${resolvedQuantity} ${quantityUnit}` : 'Unavailable'}
              </span>
            </div>
            {resolvedQuantity !== null && unitRate <= 0 ? null : resolvedQuantity === null ? (
              <p className="text-[11px] text-rose-400 pt-1">
                Order quantity unavailable. Run prediction or enter a quantity.
              </p>
            ) : (
              <>
                <div className="flex justify-between text-slate-400">
                  <span>Subtotal ({resolvedQuantity} {quantityUnit} × {displayCurrency ? `${displayCurrency} ` : ''}{unitRate}):</span>
                  <span className="text-white font-medium">
                    {displayCurrency ? `${displayCurrency} ` : ''}{subtotal?.toLocaleString()}
                  </span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>Tax:</span>
                  <span className="text-slate-300 font-medium">Calculated by server</span>
                </div>
              </>
            )}
          </div>

          {submitError && (
            <p className="text-xs text-rose-400 font-medium">{submitError}</p>
          )}

        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/10 bg-[var(--raised)] flex items-center justify-between">
          <button onClick={onClose} className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:text-white">
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            disabled={resolvedQuantity === null || isSubmitting || unitRate <= 0}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 hover:brightness-110 transition-all shadow-glass disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isSubmitting ? 'Issuing Quote...' : 'Generate & Deliver Quotation'}</span>
          </button>
        </div>

      </div>
    </div>
  );
};
