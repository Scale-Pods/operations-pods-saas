import React, { useState } from 'react';
import { X, Send, CheckCircle2, DollarSign, Calendar, Truck, FileText, MessageSquare, PhoneCall } from 'lucide-react';
import { ReorderCycleItem } from '../types';

interface RateInputModalProps {
  item: ReorderCycleItem | null;
  isOpen: boolean;
  onClose: () => void;
  onSubmitRate: (id: string, confirmedRate: number, validityDays: number, channel: 'whatsapp' | 'email' | 'both') => void;
}

export const RateInputModal: React.FC<RateInputModalProps> = ({
  item,
  isOpen,
  onClose,
  onSubmitRate
}) => {
  if (!isOpen || !item) return null;

  const [unitRate, setUnitRate] = useState<number>(item.suggestedUnitRate || 780);
  const [validityDays, setValidityDays] = useState<number>(item.quoteValidityDays || 7);
  const [deliveryDays, setDeliveryDays] = useState<string>('3-5 Business Days');
  const [selectedChannel, setSelectedChannel] = useState<'whatsapp' | 'email' | 'both'>('whatsapp');
  const [paymentTerms, setPaymentTerms] = useState<string>('Net 30 days against LC / Weighbridge slip');

  // Estimate total
  const estimatedQuantity = parseFloat(item.lastOrderQuantity) || 45;
  const subtotal = unitRate * estimatedQuantity;
  const tax = subtotal * 0.18; // standard GST/VAT
  const total = subtotal + tax;

  const handleConfirm = () => {
    onSubmitRate(item.id, unitRate, validityDays, selectedChannel);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
      <div className="relative w-full max-w-2xl liquid-glass rounded-2xl border border-white/20 shadow-glass-lg overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        
        {/* Top accent */}
        <div className="h-1.5 w-full bg-gradient-to-r from-amber-400 via-orange-500 to-cyan-400" />

        {/* Header */}
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-white/[0.02]">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                Salesperson Rate Input
              </span>
              <h2 className="text-base font-bold text-white">Issue Commercial CRR Quotation</h2>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              Customer: <span className="text-white font-medium">{item.customerName}</span> ({item.contactPerson})
            </p>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto text-slate-200 text-xs">
          
          {/* Customer Interest Summary */}
          <div className="p-3.5 rounded-xl liquid-glass-card border border-cyan-500/20 bg-cyan-500/5">
            <span className="text-[11px] font-bold text-cyan-300 uppercase tracking-wider block mb-1">
              Interest Captured via CRR Outreach
            </span>
            <p className="text-slate-300">
              {item.interestCapturedNote || 'Buyer signaled intent to reorder during automated touchpoint.'}
            </p>
            <div className="mt-2 pt-2 border-t border-white/10 flex flex-wrap gap-4 text-[11px] text-slate-400">
              <span>Product: <strong className="text-white">{item.productPreference}</strong></span>
              <span>Last Order: <strong className="text-white">{item.lastOrderQuantity}</strong> on {item.lastOrderDate}</span>
              <span>Sales Owner: <strong className="text-white">{item.salesRep}</strong></span>
            </div>
          </div>

          {/* Form Fields: Rate, Timeline, Validity */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-slate-300 font-semibold mb-1">
                Confirmed Spot Unit Rate ($/MT or per unit) *
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-slate-400 font-bold">$</span>
                <input
                  type="number"
                  value={unitRate}
                  onChange={(e) => setUnitRate(Number(e.target.value))}
                  className="w-full pl-8 pr-3 py-2 rounded-xl liquid-glass-input font-bold text-white text-sm"
                />
              </div>
              <span className="text-[10px] text-slate-400 mt-1 block">
                Suggested base benchmark: ${item.suggestedUnitRate || 760}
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
              <span className="text-white font-medium">{estimatedQuantity} MT</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Subtotal ({estimatedQuantity} MT × ${unitRate}):</span>
              <span className="text-white font-medium">${subtotal.toLocaleString()}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Applicable Tax / GST (18%):</span>
              <span className="text-white font-medium">${tax.toLocaleString()}</span>
            </div>
            <div className="pt-2 border-t border-white/10 flex justify-between text-sm font-bold text-white">
              <span>Total Quotation Amount:</span>
              <span className="text-emerald-400">${total.toLocaleString()} USD</span>
            </div>
          </div>

        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/10 bg-[#0d1322]/80 flex items-center justify-between">
          <button onClick={onClose} className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:text-white">
            Cancel
          </button>
          <button
            onClick={handleConfirm}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 hover:brightness-110 transition-all shadow-glass"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Generate & Deliver Quotation</span>
          </button>
        </div>

      </div>
    </div>
  );
};
