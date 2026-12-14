import React, { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Card, ExpiryMode, Field, inputClass, KeyType, Preset, Settings, VendorRule, ViewProps } from './lib';

const join = (list: string[]) => list.join(', ');
const split = (text: string) => text.split(',').map((v) => v.trim()).filter(Boolean);

export const SettingsView: React.FC<ViewProps & { industries: Record<string, Preset>; vendorRules: VendorRule[] }> = ({ call, notify, refresh, settings, industries, keyTypes, units, vendorRules }) => {
  const [form, setForm] = useState({ ...settings, ageing: join(settings.ageing_days.map(String)), certs: join(settings.cert_types), fields: join(settings.custom_fields) });
  const [rules, setRules] = useState<VendorRule[]>(vendorRules);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  // Choosing a type of business fills in its usual answers; each can still be changed
  const choose = (industry: string) => {
    const p = industries[industry];
    set({
      industry,
      default_key_type: p.default_key_type,
      default_unit: p.default_unit,
      expiry_mode: p.expiry_mode,
      splitting: p.splitting,
      certs: join(p.cert_types),
      fields: join(p.custom_fields)
    });
  };

  const save = async () => {
    setBusy(true);
    const res = await call('settings', {
      settings: { ...form, ageing_days: split(form.ageing).map(Number), cert_types: split(form.certs), custom_fields: split(form.fields) },
      vendorRules: rules
    });
    setBusy(false);
    notify(res.success, res.success ? 'Settings saved.' : res.error);
    if (res.success) refresh();
  };

  const keyOptions = Object.entries(keyTypes).map(([k, v]) => <option key={k} value={k}>{v}</option>);

  return (
    <div className="space-y-5">
      <Card title="Your business" hint="This sets sensible answers below. Change anything that works differently for you. Stock already received keeps its own details.">
        <Field label="Type of business">
          <select value={form.industry} onChange={(e) => choose(e.target.value)} className={inputClass}>
            {Object.entries(industries).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Goods are tracked by">
            <select value={form.default_key_type} onChange={(e) => set({ default_key_type: e.target.value as KeyType })} className={inputClass}>{keyOptions}</select>
          </Field>
          <Field label="Usual unit" hint="Used when a document does not say. Each item keeps its own unit.">
            <input list="p4-units" value={form.default_unit} onChange={(e) => set({ default_unit: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Expiry dates">
            <select value={form.expiry_mode} onChange={(e) => set({ expiry_mode: e.target.value as ExpiryMode })} className={inputClass}>
              <option value="off">Not used</option>
              <option value="optional">Optional</option>
              <option value="required">Required on every lot</option>
            </select>
          </Field>
          <Field label="Warn this many days before expiry">
            <input inputMode="numeric" value={form.expiry_alert_days} onChange={(e) => set({ expiry_alert_days: e.target.value as any })} className={inputClass} />
          </Field>
          <Field label="Extra item details" hint="Up to 8, separated by commas. For example: Brand, Size, Colour.">
            <input value={form.fields} onChange={(e) => set({ fields: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Certificate types" hint="Separated by commas.">
            <input value={form.certs} onChange={(e) => set({ certs: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Splitting a lot into smaller lots" hint="Cutting, repacking or breaking bulk.">
            <select value={String(form.splitting)} onChange={(e) => set({ splitting: e.target.value === 'true' })} className={inputClass}>
              <option value="true">Allowed</option>
              <option value="false">Not used</option>
            </select>
          </Field>
          <Field label="Cost of waste when splitting">
            <select value={String(form.absorb_waste_cost)} onChange={(e) => set({ absorb_waste_cost: e.target.value === 'true' })} className={inputClass}>
              <option value="true">Spread over the new lots</option>
              <option value="false">Leave out of new lot cost</option>
            </select>
          </Field>
        </div>
        <datalist id="p4-units">{units.map((u) => <option key={u} value={u} />)}</datalist>
      </Card>

      <Card title="Costing & ageing">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Carrying rate (% a year)" hint="Cost of money and storage for stock that is sitting.">
            <input inputMode="decimal" value={form.carrying_rate_pct} onChange={(e) => set({ carrying_rate_pct: e.target.value as any })} className={inputClass} />
          </Field>
          <Field label="Ageing limits (days)" hint="Upper limit of each band.">
            <input value={form.ageing} onChange={(e) => set({ ageing: e.target.value })} className={inputClass} />
          </Field>
          <Field label="Quantity counted as stock" hint="All are kept. Applies to new receipts.">
            <select value={form.qty_basis} onChange={(e) => set({ qty_basis: e.target.value as Settings['qty_basis'] })} className={inputClass}>
              <option value="measured">{form.industry === 'metals' ? 'Weighbridge' : 'Received'}</option>
              <option value="invoice">Invoice</option>
              <option value="theoretical">{form.industry === 'metals' ? 'Theoretical' : 'Ordered'}</option>
            </select>
          </Field>
        </div>
      </Card>

      <Card title="Vendors that differ" hint="Add a vendor only if their goods are tracked differently from the choice above.">
        {rules.map((r, i) => (
          <div key={i} className="flex gap-2">
            <input aria-label="Vendor name" placeholder="Vendor name" value={r.vendor_name} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, vendor_name: e.target.value } : x)))} className={inputClass} />
            <select aria-label="Tracked by" value={r.key_type} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, key_type: e.target.value as KeyType } : x)))} className={`${inputClass} !w-44`}>{keyOptions}</select>
            <button type="button" aria-label="Remove vendor" onClick={() => setRules(rules.filter((_, j) => j !== i))} className="btn-ghost p-2"><Trash2 className="w-4 h-4" /></button>
          </div>
        ))}
        <button type="button" onClick={() => setRules([...rules, { vendor_name: '', key_type: form.default_key_type }])} className="btn-ghost text-xs px-2 py-1 flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Add vendor</button>
      </Card>

      <button type="button" disabled={busy} onClick={save} className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold">Save settings</button>
    </div>
  );
};
