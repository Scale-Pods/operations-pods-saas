import React from 'react';
import { X } from 'lucide-react';

export interface Org { id: string; name: string; slug: string; currency: string }
export interface Lot {
  id: string; lot_no: string; sku_code: string; item_name: string; unit: string; attributes: Record<string, string>;
  vendor_name: string; key_type: KeyType; tracking_no: string; sub_no: string; parent_lot_id: string | null;
  invoice_qty: number | null; theoretical_qty: number | null; measured_qty: number | null;
  expiry_date: string | null; expires_in_days: number | null; expired: boolean;
  initial_qty: number; balance_qty: number; balance_pieces: number; status: 'available' | 'hold' | 'reserved' | 'sold';
  status_note: string; received_date: string; age_days: number; unit_cost: number; purchase_value: number; charges_value: number;
  stock_value: number; carrying_cost: number; break_even_per_kg: number;
}
export interface Entry {
  id: string; entry_type: 'receipt' | 'opening' | 'dispatch' | 'split' | 'reversal'; status: 'pending' | 'approved' | 'rejected' | 'reversed';
  title: string; source_type: string; source_ref: string; source_document: Record<string, any>; payload: Record<string, any>;
  flags: string[]; override_reason: string; created_by: string; created_at: string; decided_by: string; decided_at: string | null; decision_note: string;
}
export type KeyType = 'batch' | 'serial' | 'heat' | 'plate' | 'none';
export type ExpiryMode = 'off' | 'optional' | 'required';
export interface Preset {
  label: string; default_key_type: KeyType; default_unit: string; expiry_mode: ExpiryMode;
  splitting: boolean; cert_types: string[]; custom_fields: string[];
}
export interface Settings extends Omit<Preset, 'label'> {
  configured: boolean; industry: string; carrying_rate_pct: number; qty_basis: 'measured' | 'invoice' | 'theoretical';
  expiry_alert_days: number; absorb_waste_cost: boolean; ageing_days: number[]; opening_closed_at: string | null;
}
export interface VendorRule { vendor_name: string; key_type: KeyType }
export interface Overview {
  plan: string; p3Ready: boolean; eligible: boolean; setupNeeded: boolean; setupMessage?: string; currency: string;
  aiReady?: boolean; summary?: any; settings?: Settings; vendorRules?: VendorRule[];
  industries?: Record<string, Preset>; keyTypes?: Record<KeyType, string>; units?: string[];
}

export async function p4(path: string, body: Record<string, unknown> = {}): Promise<any> {
  try {
    const res = await fetch(`/api/p4/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return { success: false, error: res.status === 413 ? 'That file is too large to upload.' : `The server returned an error (${res.status}).` };
    }
  } catch {
    return { success: false, error: 'Could not reach the server. Check your connection and try again.' };
  }
}

/** Calls an endpoint for the current organization and user. */
export type Call = (path: string, body?: Record<string, unknown>) => Promise<any>;
export interface ViewProps {
  call: Call;
  notify: (ok: boolean, text: string) => void;
  money: (n: number) => string;
  refresh: () => void;
  settings: Settings;
  keyTypes: Record<KeyType, string>;
  units: string[];
}

export const qty = (n: number | string | null | undefined, unit = '') =>
  n === null || n === undefined || n === '' ? '—' : `${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 3 })} ${unit}`.trim();

/** Words that change with the kind of business. */
export const wording = (s: Settings) => {
  const metals = s.industry === 'metals';
  return {
    metals,
    split: metals ? 'Cut / make offcuts' : 'Split / repack',
    child: metals ? 'offcut' : 'split',
    measured: metals ? 'Weighbridge' : 'Received',
    theoretical: metals ? 'Theoretical' : 'Ordered'
  };
};

export const readBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

const STATUS: Record<string, string> = {
  available: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  hold: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  reserved: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  sold: 'bg-slate-500/15 text-slate-300 border-slate-500/30',
  pending: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  approved: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  rejected: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  reversed: 'bg-slate-500/15 text-slate-300 border-slate-500/30'
};
export const Status: React.FC<{ value: string; label?: string }> = ({ value, label }) => (
  <span className={`badge capitalize ${STATUS[value] || STATUS.sold}`}>{label || value}</span>
);

export const Field: React.FC<{ label: string; children: React.ReactNode; hint?: string }> = ({ label, children, hint }) => (
  <label className="block space-y-1">
    <span className="text-xs font-semibold text-slate-400">{label}</span>
    {children}
    {hint && <span className="block helper-text">{hint}</span>}
  </label>
);

export const inputClass = 'liquid-glass-input w-full rounded-lg px-2.5 py-2 text-sm';

export const Card: React.FC<{ title?: string; hint?: string; action?: React.ReactNode; children: React.ReactNode }> = ({ title, hint, action, children }) => (
  <section className="liquid-glass rounded-2xl p-4 space-y-3">
    {(title || action) && (
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {title && <h2 className="section-title">{title}</h2>}
          {hint && <p className="helper-text">{hint}</p>}
        </div>
        {action}
      </div>
    )}
    {children}
  </section>
);

export const Empty: React.FC<{ title: string; text: string }> = ({ title, text }) => (
  <div className="empty-state space-y-1">
    <p className="text-sm font-semibold text-white">{title}</p>
    <p className="helper-text max-w-md mx-auto">{text}</p>
  </div>
);

export const Drawer: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-50 flex justify-end bg-[rgba(2,6,23,0.6)]" onClick={onClose}>
    <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()} className="h-full w-full max-w-2xl overflow-y-auto bg-[var(--surface)] border-l border-[var(--line)] p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-bold text-white">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="btn-ghost p-1.5">
          <X className="w-4 h-4" />
        </button>
      </div>
      {children}
    </div>
  </div>
);
