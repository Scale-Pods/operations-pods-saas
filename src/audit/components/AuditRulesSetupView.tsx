import React, { useRef, useState } from 'react';
import { Building2, Download, Loader2, Pencil, Plus, Save, Sliders, Trash2, Upload, X } from 'lucide-react';
import {
  buildItemsFromRows,
  buildPartiesFromRows,
  downloadItemsTemplateCsv,
  downloadPartiesTemplateCsv,
  inspectMasterSheet,
  type MasterSheetPreview
} from '../lib/auditMasterImport';
import { AuditMasterImportModal } from './AuditMasterImportModal';
import { AuditWhatsappSection } from './AuditWhatsappSection';
import type {
  AuditDocumentType,
  AuditItemSpecField,
  AuditLegalEntity,
  AuditMasterItem,
  AuditMasterParty,
  AuditProfile,
  AuditQuotaSummary,
  AuditStockBook
} from '../types';

interface AuditRulesSetupViewProps {
  orgId: string;
  orgSlug: string;
  p3Provisioned: boolean;
  entities: AuditLegalEntity[];
  stockBooks: AuditStockBook[];
  profile: AuditProfile;
  quota?: AuditQuotaSummary;
  documentTypes: AuditDocumentType[];
  masterParties: AuditMasterParty[];
  masterItems: AuditMasterItem[];
  onProvisionP3: () => Promise<void>;
  onSaveProfile: (payload: Record<string, unknown>) => Promise<{ ok: boolean; error?: string } | void>;
}

export const AuditRulesSetupView: React.FC<AuditRulesSetupViewProps> = ({
  orgId,
  orgSlug,
  p3Provisioned,
  entities,
  stockBooks,
  profile,
  quota,
  documentTypes,
  masterParties,
  masterItems,
  onProvisionP3,
  onSaveProfile
}) => {
  const [industry, setIndustry] = useState(profile.industry_vertical || 'general');
  const [qtyAbs, setQtyAbs] = useState(String(profile.tolerances?.quantity_abs ?? 300));
  const [qtyPct, setQtyPct] = useState(String(profile.tolerances?.quantity_pct ?? 2));
  const [dateDays, setDateDays] = useState(String(profile.tolerances?.date_days ?? 1));
  const [rateVarPct, setRateVarPct] = useState(String(profile.tolerances?.rate_variance_pct ?? 0));
  const [hsnDigits, setHsnDigits] = useState(String(profile.tolerances?.hsn_prefix_digits ?? 4));
  const [minConf, setMinConf] = useState(String(profile.tolerances?.min_ocr_confidence ?? 0.75));
  const [billToText, setBillToText] = useState((profile.approved_bill_to_locations || []).join('\n'));
  const [shipToText, setShipToText] = useState((profile.approved_ship_to_locations || []).join('\n'));
  const [itemSchema, setItemSchema] = useState<AuditItemSpecField[]>(profile.item_schema || []);
  const [saving, setSaving] = useState(false);

  const [newSpecLabel, setNewSpecLabel] = useState('');
  const [newSpecType, setNewSpecType] = useState<'text' | 'numeric'>('text');
  const [newPartyName, setNewPartyName] = useState('');
  const [newPartyTax, setNewPartyTax] = useState('');
  const [newPartyEmail, setNewPartyEmail] = useState('');
  const [newPartyWhatsapp, setNewPartyWhatsapp] = useState('');
  const [newPartyType, setNewPartyType] = useState<'vendor' | 'customer' | 'broker' | 'transporter'>('vendor');
  const [editingPartyId, setEditingPartyId] = useState<string | null>(null);
  const [newItemCode, setNewItemCode] = useState('');
  const [newItemName, setNewItemName] = useState('');
  const [newItemMinRate, setNewItemMinRate] = useState('');
  const [newItemMaxRate, setNewItemMaxRate] = useState('');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [newDocName, setNewDocName] = useState('');
  const [newDocFlow, setNewDocFlow] = useState<'purchase' | 'sales'>('purchase');
  const [topupCeiling, setTopupCeiling] = useState(
    profile.settings?.topup_ceiling_pages !== undefined ? String(profile.settings.topup_ceiling_pages) : '10000'
  );
  const [alertEmail, setAlertEmail] = useState(profile.settings?.internal_alert_email || '');
  const [importingParties, setImportingParties] = useState(false);
  const [partyImportMsg, setPartyImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [importingItems, setImportingItems] = useState(false);
  const [itemImportMsg, setItemImportMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [importPreview, setImportPreview] = useState<MasterSheetPreview | null>(null);
  const partyFileRef = useRef<HTMLInputElement>(null);
  const itemFileRef = useRef<HTMLInputElement>(null);

  const handleImportPartiesFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPartyImportMsg(null);
    const { preview, error } = await inspectMasterSheet(file, 'parties');
    if (!preview || error) {
      setPartyImportMsg({ ok: false, text: error || 'Could not read uploaded file.' });
      return;
    }
    setImportPreview(preview);
  };

  const handleImportItemsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setItemImportMsg(null);
    const { preview, error } = await inspectMasterSheet(file, 'items');
    if (!preview || error) {
      setItemImportMsg({ ok: false, text: error || 'Could not read uploaded file.' });
      return;
    }
    setImportPreview(preview);
  };

  const handleConfirmMasterImport = async ({
    dataRows,
    mapping
  }: {
    dataRows: Array<Record<string, string>>;
    mapping: Record<string, string>;
  }) => {
    if (!importPreview) return;
    const isParties = importPreview.kind === 'parties';
    const setBusy = isParties ? setImportingParties : setImportingItems;
    const setMsg = isParties ? setPartyImportMsg : setItemImportMsg;

    setBusy(true);
    setMsg(null);
    try {
      const parsed = isParties
        ? buildPartiesFromRows(dataRows, mapping, masterParties)
        : buildItemsFromRows(dataRows, mapping, masterItems);
      if (parsed.error || parsed.rows.length === 0) {
        setMsg({ ok: false, text: parsed.error || 'No valid rows found.' });
        return;
      }
      const payloadKey = isParties ? 'masterParties' : 'masterItems';
      for (let i = 0; i < parsed.rows.length; i += 100) {
        const res = await onSaveProfile({ [payloadKey]: parsed.rows.slice(i, i + 100) });
        if (res && !res.ok) {
          setMsg({ ok: false, text: res.error || 'Import failed.' });
          return;
        }
      }
      setMsg({
        ok: true,
        text: `Imported ${parsed.created} new, ${parsed.updated} updated${parsed.skipped ? ` (${parsed.skipped} skipped)` : ''}.`
      });
      setImportPreview(null);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Import failed.' });
    } finally {
      setBusy(false);
    }
  };

  const addSpecField = () => {
    if (!newSpecLabel.trim()) return;
    const key = newSpecLabel.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
    setItemSchema((prev) => [
      ...prev,
      {
        key,
        label: newSpecLabel.trim(),
        data_type: newSpecType,
        comparison_mode: newSpecType === 'numeric' ? 'tolerance' : 'strict',
        tolerance_pct: newSpecType === 'numeric' ? 1 : undefined
      }
    ]);
    setNewSpecLabel('');
  };

  const handleSaveRules = async () => {
    setSaving(true);
    try {
      await onSaveProfile({
        profilePatch: {
          industry_vertical: industry,
          plan_tier: profile.plan_tier,
          item_schema: itemSchema,
          approved_bill_to_locations: billToText.split('\n').map((s) => s.trim()).filter(Boolean),
          approved_ship_to_locations: shipToText.split('\n').map((s) => s.trim()).filter(Boolean),
          tolerances: {
            ...profile.tolerances,
            quantity_abs: Number(qtyAbs) || 0,
            quantity_pct: Number(qtyPct) || 0,
            weight_abs: Number(qtyAbs) || 0,
            weight_pct: Number(qtyPct) || 0,
            date_days: Number(dateDays) || 0,
            rate_variance_pct: Number(rateVarPct) || 0,
            hsn_prefix_digits: Number(hsnDigits) || 4,
            min_ocr_confidence: Number(minConf) || 0.75
          },
          settings: {
            ...(profile.settings || {}),
            topup_ceiling_pages: topupCeiling.trim() ? Math.max(0, Number(topupCeiling) || 0) : null,
            internal_alert_email: alertEmail.trim()
          }
        }
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveParty = async () => {
    if (!newPartyName.trim()) return;
    await onSaveProfile({
      masterParties: [{
        ...(editingPartyId ? { id: editingPartyId } : {}),
        party_type: newPartyType,
        canonical_name: newPartyName.trim(),
        tax_id: newPartyTax.trim(),
        contact_email: newPartyEmail.trim(),
        whatsapp_phone: newPartyWhatsapp.trim(),
        aliases: [],
        is_approved: true
      }]
    });
    setEditingPartyId(null);
    setNewPartyName('');
    setNewPartyTax('');
    setNewPartyEmail('');
    setNewPartyWhatsapp('');
  };

  const handleSaveItem = async () => {
    if (!newItemCode.trim() || !newItemName.trim()) return;
    await onSaveProfile({
      masterItems: [{
        ...(editingItemId ? { id: editingItemId } : {}),
        item_code: newItemCode.trim(),
        canonical_name: newItemName.trim(),
        min_rate: newItemMinRate !== '' ? Number(newItemMinRate) : null,
        max_rate: newItemMaxRate !== '' ? Number(newItemMaxRate) : null,
        default_unit: 'KG',
        currency: 'INR'
      }]
    });
    setEditingItemId(null);
    setNewItemCode('');
    setNewItemName('');
    setNewItemMinRate('');
    setNewItemMaxRate('');
  };

  const handleAddCustomDocType = async () => {
    if (!newDocName.trim()) return;
    const code = newDocName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_');
    await onSaveProfile({
      customDocTypes: [{ code: `custom_${code}`, display_name: newDocName.trim(), flow: newDocFlow, min_plan: 'growth', field_schema: [] }]
    });
    setNewDocName('');
  };

  return (
    <div className="space-y-5">
      {!p3Provisioned && (
        <div className="p-4 rounded-xl border border-amber-500/40 bg-amber-500/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-amber-200">P3 Tables Not Provisioned Yet for "{orgSlug}"</p>
            <p className="text-xs text-amber-300/80">Create isolated per-org tables (org_{orgSlug}_audit_*) in Supabase before running audits.</p>
          </div>
          <button type="button" onClick={onProvisionP3} className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold shrink-0">
            Provision P3 Tables
          </button>
        </div>
      )}

      <div className="liquid-glass rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Building2 className="w-4 h-4 text-cyan-400" />
          <h3 className="text-sm font-semibold text-white">Entity & Stock Book Separation</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-[var(--raised)] border border-[var(--line)]">
            <p className="text-slate-400 mb-1">Legal Entities ({entities.length})</p>
            {entities.map((e) => (
              <div key={e.id} className="text-white font-medium">{e.entity_code} · {e.legal_name} {e.tax_registration_no ? `(${e.tax_registration_no})` : ''}</div>
            ))}
          </div>
          <div className="p-3 rounded-lg bg-[var(--raised)] border border-[var(--line)]">
            <p className="text-slate-400 mb-1">Stock Books ({stockBooks.length})</p>
            {stockBooks.map((b) => (
              <div key={b.id} className="text-white font-medium">{b.book_code} · {b.book_name}</div>
            ))}
          </div>
        </div>
      </div>

      <div className="liquid-glass rounded-xl p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-cyan-400" />
            <h3 className="text-sm font-semibold text-white">Dynamic Audit Rules & Tolerances</h3>
          </div>
          <button type="button" disabled={saving} onClick={handleSaveRules} className="glass-btn-primary px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5">
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving…' : 'Save Rules'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Industry Vertical</label>
            <input value={industry} onChange={(e) => setIndustry(e.target.value)} className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5" />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Qty/Weight Tolerance (±abs)</label>
            <input type="number" value={qtyAbs} onChange={(e) => setQtyAbs(e.target.value)} className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5" />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Qty Tolerance (%)</label>
            <input type="number" step="0.1" value={qtyPct} onChange={(e) => setQtyPct(e.target.value)} className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5" />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Date Tolerance (±days)</label>
            <input type="number" value={dateDays} onChange={(e) => setDateDays(e.target.value)} className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5" />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Rate Variance (%)</label>
            <input type="number" step="0.1" value={rateVarPct} onChange={(e) => setRateVarPct(e.target.value)} className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5" />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">HSN Prefix Digits</label>
            <input type="number" value={hsnDigits} onChange={(e) => setHsnDigits(e.target.value)} className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5" />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Min OCR Confidence (0-1)</label>
            <input type="number" step="0.05" value={minConf} onChange={(e) => setMinConf(e.target.value)} className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5" />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Approved Bill-To Locations (one per line)</label>
            <textarea rows={3} value={billToText} onChange={(e) => setBillToText(e.target.value)} className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5" />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Approved Ship-To / Delivery Locations (one per line)</label>
            <textarea rows={3} value={shipToText} onChange={(e) => setShipToText(e.target.value)} className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5" />
          </div>
        </div>

        <div className="pt-2 border-t border-[var(--line)] space-y-2">
          <p className="text-xs font-semibold text-white">Custom Item Specification Fields (Any Industry)</p>
          <div className="flex flex-wrap gap-2">
            {itemSchema.map((f) => (
              <span key={f.key} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--raised)] border border-[var(--line)] text-xs text-slate-200">
                {f.label} <span className="text-slate-400">({f.data_type})</span>
                <button type="button" onClick={() => setItemSchema((p) => p.filter((x) => x.key !== f.key))} className="text-slate-400 hover:text-rose-400">
                  <Trash2 className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <input value={newSpecLabel} onChange={(e) => setNewSpecLabel(e.target.value)} placeholder="Add spec field (e.g. Expiry Date, Thickness, Purity %)" className="liquid-glass-input rounded-lg px-2.5 py-1.5 text-xs flex-1 min-w-[200px]" />
            <select value={newSpecType} onChange={(e) => setNewSpecType(e.target.value as 'text' | 'numeric')} className="liquid-glass-input rounded-lg px-2.5 py-1.5 text-xs">
              <option value="text">Text</option>
              <option value="numeric">Numeric</option>
            </select>
            <button type="button" onClick={addSpecField} className="btn-secondary px-3 py-1.5 rounded-lg text-xs flex items-center gap-1">
              <Plus className="w-3.5 h-3.5" /> Add Field
            </button>
          </div>
        </div>

        <div className="pt-3 border-t border-[var(--line)] grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="space-y-2">
            <p className="font-semibold text-white">Page Quota Top-Ups & Admin Cap Controls</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-slate-400 mb-1">Admin Top-Up Ceiling (pages)</label>
                <input
                  type="number"
                  min={0}
                  value={topupCeiling}
                  onChange={(e) => setTopupCeiling(e.target.value)}
                  className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Quota Alert Email (Client / Owner)</label>
                <input
                  type="email"
                  value={alertEmail}
                  onChange={(e) => setAlertEmail(e.target.value)}
                  placeholder="Defaults to org owner email"
                  className="liquid-glass-input w-full rounded-lg px-2.5 py-1.5"
                />
              </div>
            </div>
            <p className="text-[11px] text-slate-400">
              Active prepaid top-up balance:{' '}
              <strong className="text-slate-200">{(quota?.topup_remaining || 0).toLocaleString()} pgs</strong>
              {quota?.next_topup_expiry ? ` (expires ${quota.next_topup_expiry.slice(0, 10)})` : ''}. Top-up packs carry 12-month validity and are credited automatically after verified billing checkout.
            </p>
          </div>
        </div>
      </div>

      <AuditWhatsappSection orgId={orgId} orgSlug={orgSlug} planTier={profile.plan_tier} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
        <div className="liquid-glass rounded-xl p-4 space-y-3">
          <h3 className="text-sm font-semibold text-white">Document Types ({documentTypes.length})</h3>
          <div className="max-h-44 overflow-y-auto space-y-1">
            {documentTypes.map((dt) => (
              <div key={dt.id} className="flex items-center justify-between gap-2 py-1 border-b border-[var(--line)]">
                <span className="text-slate-200 truncate">{dt.display_name}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-[10px] uppercase text-slate-400">{dt.min_plan}</span>
                  {!dt.is_system && dt.organisation_id && (
                    <button
                      type="button"
                      title="Delete custom document type"
                      onClick={() => onSaveProfile({ deleteCustomDocTypeIds: [dt.id] })}
                      className="text-slate-400 hover:text-rose-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="flex gap-1.5">
            <input value={newDocName} onChange={(e) => setNewDocName(e.target.value)} placeholder="Custom doc name" className="liquid-glass-input flex-1 rounded-lg px-2 py-1.5" />
            <select value={newDocFlow} onChange={(e) => setNewDocFlow(e.target.value as 'purchase' | 'sales')} className="liquid-glass-input rounded-lg px-2 py-1.5">
              <option value="purchase">Purchase</option>
              <option value="sales">Sales</option>
            </select>
            <button type="button" onClick={handleAddCustomDocType} className="btn-secondary px-2.5 rounded-lg">Add</button>
          </div>
        </div>

        <div className="liquid-glass rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-sm font-semibold text-white">Approved Parties ({masterParties.length})</h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={downloadPartiesTemplateCsv}
                title="Download CSV template"
                className="btn-ghost px-2 py-1 rounded text-[10px] text-slate-300 inline-flex items-center gap-1"
              >
                <Download className="w-3 h-3" /> Template
              </button>
              <button
                type="button"
                disabled={importingParties}
                onClick={() => partyFileRef.current?.click()}
                className="btn-secondary px-2 py-1 rounded text-[10px] inline-flex items-center gap-1"
              >
                {importingParties ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                {importingParties ? 'Importing…' : 'Upload CSV/XLSX'}
              </button>
              <input
                ref={partyFileRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={handleImportPartiesFile}
              />
            </div>
          </div>
          {partyImportMsg && (
            <p className={`text-[11px] rounded px-2 py-1 border ${partyImportMsg.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200' : 'bg-rose-500/10 border-rose-500/30 text-rose-200'}`}>
              {partyImportMsg.text}
            </p>
          )}
          <div className="max-h-44 overflow-y-auto space-y-1">
            {masterParties.map((p, i) => (
              <div key={p.id || i} className="flex items-center justify-between gap-2 py-1 border-b border-[var(--line)]">
                <div className="min-w-0">
                  <span className="text-slate-200 truncate block">{p.canonical_name}</span>
                  {(p.custom_fields?.contact_email || p.custom_fields?.whatsapp_phone) && (
                    <span className="text-[10px] text-slate-400 truncate block">
                      {[p.custom_fields?.contact_email, p.custom_fields?.whatsapp_phone].filter(Boolean).join(' · ')}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] font-mono text-slate-400">{p.tax_id || p.party_type}</span>
                  {p.id && (
                    <>
                      <button
                        type="button"
                        title="Edit party"
                        onClick={() => {
                          setEditingPartyId(p.id || null);
                          setNewPartyName(p.canonical_name);
                          setNewPartyTax(p.tax_id || '');
                          setNewPartyEmail(String(p.custom_fields?.contact_email || ''));
                          setNewPartyWhatsapp(String(p.custom_fields?.whatsapp_phone || ''));
                          setNewPartyType(p.party_type);
                        }}
                        className="text-slate-400 hover:text-cyan-300"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="Delete party"
                        onClick={() => onSaveProfile({ deleteMasterPartyIds: [p.id] })}
                        className="text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-1.5">
            <div className="flex gap-1.5">
              <input value={newPartyName} onChange={(e) => setNewPartyName(e.target.value)} placeholder="Party legal name" className="liquid-glass-input flex-1 rounded-lg px-2 py-1.5" />
              <select value={newPartyType} onChange={(e) => setNewPartyType(e.target.value as 'vendor' | 'customer' | 'broker' | 'transporter')} className="liquid-glass-input rounded-lg px-2 py-1.5">
                <option value="vendor">Vendor</option>
                <option value="customer">Customer</option>
                <option value="broker">Broker</option>
                <option value="transporter">Transporter</option>
              </select>
            </div>
            <div className="flex gap-1.5">
              <input value={newPartyEmail} onChange={(e) => setNewPartyEmail(e.target.value)} placeholder="Contact Email (for rejection alerts)" className="liquid-glass-input flex-1 rounded-lg px-2 py-1.5" />
              <input value={newPartyWhatsapp} onChange={(e) => setNewPartyWhatsapp(e.target.value)} placeholder="WhatsApp (+91...)" className="liquid-glass-input flex-1 rounded-lg px-2 py-1.5 font-mono" />
            </div>
            <div className="flex gap-1.5">
              <input value={newPartyTax} onChange={(e) => setNewPartyTax(e.target.value)} placeholder="Tax ID / GSTIN" className="liquid-glass-input flex-1 rounded-lg px-2 py-1.5 font-mono" />
              <button type="button" onClick={handleSaveParty} className="btn-secondary px-3 rounded-lg">
                {editingPartyId ? 'Save' : 'Add'}
              </button>
              {editingPartyId && (
                <button
                  type="button"
                  title="Cancel edit"
                  onClick={() => {
                    setEditingPartyId(null);
                    setNewPartyName('');
                    setNewPartyTax('');
                    setNewPartyEmail('');
                    setNewPartyWhatsapp('');
                  }}
                  className="btn-ghost px-2 rounded-lg text-slate-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="liquid-glass rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <h3 className="text-sm font-semibold text-white">Items & Rate Bounds ({masterItems.length})</h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={downloadItemsTemplateCsv}
                title="Download CSV template"
                className="btn-ghost px-2 py-1 rounded text-[10px] text-slate-300 inline-flex items-center gap-1"
              >
                <Download className="w-3 h-3" /> Template
              </button>
              <button
                type="button"
                disabled={importingItems}
                onClick={() => itemFileRef.current?.click()}
                className="btn-secondary px-2 py-1 rounded text-[10px] inline-flex items-center gap-1"
              >
                {importingItems ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                {importingItems ? 'Importing…' : 'Upload CSV/XLSX'}
              </button>
              <input
                ref={itemFileRef}
                type="file"
                accept=".csv,.xlsx,.xls"
                className="hidden"
                onChange={handleImportItemsFile}
              />
            </div>
          </div>
          {itemImportMsg && (
            <p className={`text-[11px] rounded px-2 py-1 border ${itemImportMsg.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200' : 'bg-rose-500/10 border-rose-500/30 text-rose-200'}`}>
              {itemImportMsg.text}
            </p>
          )}
          <div className="max-h-44 overflow-y-auto space-y-1">
            {masterItems.map((it, i) => (
              <div key={it.id || i} className="flex items-center justify-between gap-2 py-1 border-b border-[var(--line)]">
                <span className="text-slate-200 truncate">{it.canonical_name}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="text-[10px] font-mono text-slate-400">{it.min_rate ?? '—'}–{it.max_rate ?? '—'}</span>
                  {it.id && (
                    <>
                      <button
                        type="button"
                        title="Edit item"
                        onClick={() => {
                          setEditingItemId(it.id || null);
                          setNewItemCode(it.item_code);
                          setNewItemName(it.canonical_name);
                          setNewItemMinRate(it.min_rate !== null && it.min_rate !== undefined ? String(it.min_rate) : '');
                          setNewItemMaxRate(it.max_rate !== null && it.max_rate !== undefined ? String(it.max_rate) : '');
                        }}
                        className="text-slate-400 hover:text-cyan-300"
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="Delete item"
                        onClick={() => onSaveProfile({ deleteMasterItemIds: [it.id] })}
                        className="text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-1.5">
            <div className="flex gap-1.5">
              <input value={newItemCode} onChange={(e) => setNewItemCode(e.target.value)} placeholder="SKU / Code" className="liquid-glass-input w-24 rounded-lg px-2 py-1.5 font-mono" />
              <input value={newItemName} onChange={(e) => setNewItemName(e.target.value)} placeholder="Item name" className="liquid-glass-input flex-1 rounded-lg px-2 py-1.5" />
            </div>
            <div className="flex gap-1.5">
              <input type="number" value={newItemMinRate} onChange={(e) => setNewItemMinRate(e.target.value)} placeholder="Min rate" className="liquid-glass-input w-24 rounded-lg px-2 py-1.5" />
              <input type="number" value={newItemMaxRate} onChange={(e) => setNewItemMaxRate(e.target.value)} placeholder="Max rate" className="liquid-glass-input w-24 rounded-lg px-2 py-1.5" />
              <button type="button" onClick={handleSaveItem} className="btn-secondary flex-1 rounded-lg">
                {editingItemId ? 'Save' : 'Add Item'}
              </button>
              {editingItemId && (
                <button
                  type="button"
                  title="Cancel edit"
                  onClick={() => {
                    setEditingItemId(null);
                    setNewItemCode('');
                    setNewItemName('');
                    setNewItemMinRate('');
                    setNewItemMaxRate('');
                  }}
                  className="btn-ghost px-2 rounded-lg text-slate-400"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {importPreview && (
        <AuditMasterImportModal
          preview={importPreview}
          busy={importPreview.kind === 'parties' ? importingParties : importingItems}
          error={
            importPreview.kind === 'parties'
              ? partyImportMsg && !partyImportMsg.ok
                ? partyImportMsg.text
                : ''
              : itemImportMsg && !itemImportMsg.ok
                ? itemImportMsg.text
                : ''
          }
          onCancel={() => setImportPreview(null)}
          onConfirm={handleConfirmMasterImport}
        />
      )}
    </div>
  );
};
