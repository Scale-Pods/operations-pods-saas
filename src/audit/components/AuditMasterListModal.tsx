import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Download,
  Loader2,
  Pencil,
  Search,
  Trash2,
  X,
  XCircle
} from 'lucide-react';
import { exportMasterItemsFile, exportMasterPartiesFile } from '../lib/auditExport';
import type { AuditMasterItem, AuditMasterParty } from '../types';

export type PartyApprovalFilter = 'all' | 'approved' | 'unapproved';

interface AuditMasterListModalProps {
  mode: 'parties' | 'items';
  parties: AuditMasterParty[];
  items: AuditMasterItem[];
  initialPartyFilter?: PartyApprovalFilter;
  onClose: () => void;
  onSaveProfile: (payload: Record<string, unknown>) => Promise<{ ok: boolean; error?: string } | void>;
}

export const AuditMasterListModal: React.FC<AuditMasterListModalProps> = ({
  mode,
  parties,
  items,
  initialPartyFilter = 'all',
  onClose,
  onSaveProfile
}) => {
  const [search, setSearch] = useState('');
  const [partyFilter, setPartyFilter] = useState<PartyApprovalFilter>(initialPartyFilter);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Inline row edit state for Parties
  const [editPartyId, setEditPartyId] = useState<string | null>(null);
  const [epName, setEpName] = useState('');
  const [epType, setEpType] = useState<'vendor' | 'customer' | 'broker' | 'transporter'>('vendor');
  const [epTax, setEpTax] = useState('');
  const [epEmail, setEpEmail] = useState('');
  const [epWhatsapp, setEpWhatsapp] = useState('');
  const [epApproved, setEpApproved] = useState(true);

  // Inline row edit state for Items
  const [editItemId, setEditItemId] = useState<string | null>(null);
  const [eiCode, setEiCode] = useState('');
  const [eiName, setEiName] = useState('');
  const [eiMinRate, setEiMinRate] = useState('');
  const [eiMaxRate, setEiMaxRate] = useState('');
  const [eiUnit, setEiUnit] = useState('KG');

  const approvedCount = useMemo(() => parties.filter((p) => p.is_approved !== false).length, [parties]);
  const unapprovedCount = useMemo(() => parties.filter((p) => p.is_approved === false).length, [parties]);

  const filteredParties = useMemo(() => {
    const q = search.trim().toLowerCase();
    return parties.filter((p) => {
      const isApproved = p.is_approved !== false;
      if (partyFilter === 'approved' && !isApproved) return false;
      if (partyFilter === 'unapproved' && isApproved) return false;
      if (!q) return true;
      const email = String(p.custom_fields?.contact_email || '').toLowerCase();
      const wa = String(p.custom_fields?.whatsapp_phone || '').toLowerCase();
      return (
        p.canonical_name.toLowerCase().includes(q) ||
        (p.tax_id || '').toLowerCase().includes(q) ||
        (p.party_type || '').toLowerCase().includes(q) ||
        email.includes(q) ||
        wa.includes(q)
      );
    });
  }, [parties, partyFilter, search]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.canonical_name.toLowerCase().includes(q) ||
        (it.item_code || '').toLowerCase().includes(q) ||
        (it.classification_code || '').toLowerCase().includes(q)
    );
  }, [items, search]);

  const visibleIds = useMemo(() => {
    if (mode === 'parties') return filteredParties.map((p) => p.id).filter(Boolean) as string[];
    return filteredItems.map((it) => it.id).filter(Boolean) as string[];
  }, [mode, filteredParties, filteredItems]);

  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));

  const toggleSelectAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleIds.forEach((id) => next.delete(id));
      } else {
        visibleIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const toggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const startEditParty = (p: AuditMasterParty) => {
    if (!p.id) return;
    setEditPartyId(p.id);
    setEpName(p.canonical_name || '');
    setEpType(p.party_type || 'vendor');
    setEpTax(p.tax_id || '');
    setEpEmail(String(p.custom_fields?.contact_email || ''));
    setEpWhatsapp(String(p.custom_fields?.whatsapp_phone || ''));
    setEpApproved(p.is_approved !== false);
  };

  const saveEditParty = async (original: AuditMasterParty) => {
    if (!epName.trim() || !original.id) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onSaveProfile({
        masterParties: [
          {
            id: original.id,
            party_type: epType,
            party_code: original.party_code || '',
            canonical_name: epName.trim(),
            tax_id: epTax.trim(),
            payment_terms: original.payment_terms || '',
            aliases: original.aliases || [],
            is_approved: epApproved,
            custom_fields: original.custom_fields || {},
            contact_email: epEmail.trim(),
            whatsapp_phone: epWhatsapp.trim()
          }
        ]
      });
      if (res && !res.ok) {
        setFeedback({ ok: false, text: res.error || 'Could not update party.' });
      } else {
        setEditPartyId(null);
        setFeedback({ ok: true, text: `Updated "${epName.trim()}".` });
      }
    } finally {
      setBusy(false);
    }
  };

  const toggleApproveSingle = async (p: AuditMasterParty) => {
    if (!p.id) return;
    setBusy(true);
    setFeedback(null);
    const nextApproved = p.is_approved === false;
    try {
      const res = await onSaveProfile({
        masterParties: [
          {
            id: p.id,
            party_type: p.party_type,
            party_code: p.party_code || '',
            canonical_name: p.canonical_name,
            tax_id: p.tax_id || '',
            payment_terms: p.payment_terms || '',
            aliases: p.aliases || [],
            is_approved: nextApproved,
            custom_fields: p.custom_fields || {}
          }
        ]
      });
      if (res && !res.ok) {
        setFeedback({ ok: false, text: res.error || 'Could not update status.' });
      } else {
        setFeedback({
          ok: true,
          text: `"${p.canonical_name}" marked ${nextApproved ? 'Approved' : 'Unapproved'}.`
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleBulkPartyApprove = async (nextApproved: boolean) => {
    const targets = parties.filter((p) => p.id && selectedIds.has(p.id));
    if (targets.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onSaveProfile({
        masterParties: targets.map((p) => ({
          id: p.id,
          party_type: p.party_type,
          party_code: p.party_code || '',
          canonical_name: p.canonical_name,
          tax_id: p.tax_id || '',
          payment_terms: p.payment_terms || '',
          aliases: p.aliases || [],
          is_approved: nextApproved,
          custom_fields: p.custom_fields || {}
        }))
      });
      if (res && !res.ok) {
        setFeedback({ ok: false, text: res.error || 'Bulk update failed.' });
      } else {
        setSelectedIds(new Set());
        setFeedback({
          ok: true,
          text: `Marked ${targets.length} party(ies) as ${nextApproved ? 'Approved' : 'Unapproved'}.`
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteIds = async (ids: string[]) => {
    if (ids.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onSaveProfile(
        mode === 'parties' ? { deleteMasterPartyIds: ids } : { deleteMasterItemIds: ids }
      );
      if (res && !res.ok) {
        setFeedback({ ok: false, text: res.error || 'Delete failed.' });
      } else {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.delete(id));
          return next;
        });
        setFeedback({ ok: true, text: `Deleted ${ids.length} record(s).` });
      }
    } finally {
      setBusy(false);
    }
  };

  const startEditItem = (it: AuditMasterItem) => {
    if (!it.id) return;
    setEditItemId(it.id);
    setEiCode(it.item_code || '');
    setEiName(it.canonical_name || '');
    setEiMinRate(it.min_rate !== null && it.min_rate !== undefined ? String(it.min_rate) : '');
    setEiMaxRate(it.max_rate !== null && it.max_rate !== undefined ? String(it.max_rate) : '');
    setEiUnit(it.default_unit || 'KG');
  };

  const saveEditItem = async (original: AuditMasterItem) => {
    if (!eiCode.trim() || !eiName.trim() || !original.id) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await onSaveProfile({
        masterItems: [
          {
            id: original.id,
            item_code: eiCode.trim(),
            canonical_name: eiName.trim(),
            classification_code: original.classification_code || '',
            default_unit: eiUnit.trim() || 'KG',
            min_rate: eiMinRate !== '' ? Number(eiMinRate) : null,
            max_rate: eiMaxRate !== '' ? Number(eiMaxRate) : null,
            currency: original.currency || 'INR',
            aliases: original.aliases || []
          }
        ]
      });
      if (res && !res.ok) {
        setFeedback({ ok: false, text: res.error || 'Could not update item.' });
      } else {
        setEditItemId(null);
        setFeedback({ ok: true, text: `Updated "${eiName.trim()}".` });
      }
    } finally {
      setBusy(false);
    }
  };

  const selectedList = Array.from(selectedIds);
  const currentCount = mode === 'parties' ? filteredParties.length : filteredItems.length;

  return (
    <div className="fixed inset-0 !m-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="p3-card w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--p3-line)] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="p3-font-display text-base font-bold text-white">
              {mode === 'parties' ? 'Parties Directory' : 'Items & Rate Bounds'} ({currentCount})
            </h3>
            <p className="text-xs text-slate-400">
              {mode === 'parties'
                ? 'Search, filter approved vs unapproved counterparties, edit contact details, or export the filtered list.'
                : 'Inspect, inline-edit, delete, or export all SKU rate bounds.'}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() =>
                mode === 'parties'
                  ? exportMasterPartiesFile(filteredParties, 'csv', partyFilter)
                  : exportMasterItemsFile(filteredItems, 'csv')
              }
              className="btn-secondary px-3 py-1.5 rounded-lg text-xs inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={() =>
                mode === 'parties'
                  ? exportMasterPartiesFile(filteredParties, 'xlsx', partyFilter)
                  : exportMasterItemsFile(filteredItems, 'xlsx')
              }
              className="btn-secondary px-3 py-1.5 rounded-lg text-xs inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close list"
              className="btn-secondary w-8 h-8 rounded-lg grid place-items-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search, Filter & Bulk Actions */}
        <div className="px-5 py-3 border-b border-[var(--p3-line)] bg-[var(--p3-well)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  mode === 'parties'
                    ? 'Search party name, GSTIN, email, WhatsApp...'
                    : 'Search SKU, item name, HSN code...'
                }
                className="liquid-glass-input w-full rounded-lg pl-8 pr-3 py-1.5 text-xs"
              />
            </div>

            {mode === 'parties' && (
              <div className="inline-flex rounded-lg p-0.5 border border-[var(--p3-line)] bg-[var(--p3-c1)] text-[11px] font-semibold">
                {(
                  [
                    ['all', `All (${parties.length})`],
                    ['approved', `Approved (${approvedCount})`],
                    ['unapproved', `Unapproved (${unapprovedCount})`]
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setPartyFilter(key);
                      setSelectedIds(new Set());
                    }}
                    className={`px-2.5 py-1 rounded-md transition-colors ${
                      partyFilter === key ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {selectedList.length > 0 && (
            <div className="flex items-center gap-2 text-xs">
              {mode === 'parties' && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleBulkPartyApprove(true)}
                    className="btn-secondary px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1 text-emerald-300"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Approve ({selectedList.length})
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleBulkPartyApprove(false)}
                    className="btn-secondary px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1 text-amber-300"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Unapprove
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => handleDeleteIds(selectedList)}
                className="btn-secondary px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1 text-rose-300"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete ({selectedList.length})
              </button>
            </div>
          )}
        </div>

        {feedback && (
          <div
            className={`mx-5 mt-3 px-3 py-2 rounded-lg text-xs border ${
              feedback.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Table */}
        <div className="flex-1 overflow-auto mt-2">
          {currentCount === 0 ? (
            <div className="py-16 text-center text-xs text-slate-400">
              No {mode === 'parties' ? 'parties' : 'items'} match this filter.
            </div>
          ) : mode === 'parties' ? (
            <table className="p3-table min-w-[860px] text-xs">
              <thead>
                <tr>
                  <th className="w-10">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all visible parties"
                      className="rounded border-slate-500"
                    />
                  </th>
                  <th>Legal Name</th>
                  <th>Type</th>
                  <th>Status</th>
                  <th>GSTIN / Tax ID</th>
                  <th>Email</th>
                  <th>WhatsApp</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredParties.map((p, idx) => {
                  const id = p.id || '';
                  const isEditing = Boolean(id && editPartyId === id);
                  const isApproved = p.is_approved !== false;

                  return (
                    <tr key={id || idx} data-accent={isApproved ? 'ok' : 'rev'}>
                      <td>
                        {id && (
                          <input
                            type="checkbox"
                            checked={selectedIds.has(id)}
                            onChange={() => toggleRow(id)}
                            aria-label={`Select ${p.canonical_name}`}
                            className="rounded border-slate-500"
                          />
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input
                            value={epName}
                            onChange={(e) => setEpName(e.target.value)}
                            className="liquid-glass-input w-full rounded px-2 py-1 text-xs"
                          />
                        ) : (
                          <span className="font-semibold text-white">{p.canonical_name}</span>
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <select
                            value={epType}
                            onChange={(e) => setEpType(e.target.value as 'vendor' | 'customer' | 'broker' | 'transporter')}
                            className="liquid-glass-input rounded px-2 py-1 text-xs"
                          >
                            <option value="vendor">vendor</option>
                            <option value="customer">customer</option>
                            <option value="broker">broker</option>
                            <option value="transporter">transporter</option>
                          </select>
                        ) : (
                          <span className="capitalize text-slate-300">{p.party_type}</span>
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <label className="inline-flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={epApproved}
                              onChange={(e) => setEpApproved(e.target.checked)}
                              className="rounded border-slate-500"
                            />
                            <span>{epApproved ? 'Approved' : 'Unapproved'}</span>
                          </label>
                        ) : (
                          <button
                            type="button"
                            disabled={busy || !id}
                            onClick={() => toggleApproveSingle(p)}
                            title="Click to toggle Approved / Unapproved"
                            className={`p3-chip ${isApproved ? 'ok' : 'rev'} cursor-pointer hover:brightness-110`}
                          >
                            {isApproved ? 'Approved' : 'Unapproved'}
                          </button>
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input
                            value={epTax}
                            onChange={(e) => setEpTax(e.target.value)}
                            className="liquid-glass-input w-full rounded px-2 py-1 font-mono text-xs"
                          />
                        ) : (
                          <span className="font-mono text-slate-300">{p.tax_id || '—'}</span>
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input
                            value={epEmail}
                            onChange={(e) => setEpEmail(e.target.value)}
                            className="liquid-glass-input w-full rounded px-2 py-1 text-xs"
                          />
                        ) : (
                          <span className="text-slate-300">{String(p.custom_fields?.contact_email || '—')}</span>
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input
                            value={epWhatsapp}
                            onChange={(e) => setEpWhatsapp(e.target.value)}
                            className="liquid-glass-input w-full rounded px-2 py-1 font-mono text-xs"
                          />
                        ) : (
                          <span className="font-mono text-slate-300">{String(p.custom_fields?.whatsapp_phone || '—')}</span>
                        )}
                      </td>
                      <td className="text-right">
                        {id && (
                          <div className="inline-flex items-center gap-1.5">
                            {isEditing ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => saveEditParty(p)}
                                  className="glass-btn-primary px-2.5 py-1 rounded text-[11px] inline-flex items-center gap-1"
                                >
                                  {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditPartyId(null)}
                                  className="btn-secondary px-2 py-1 rounded text-[11px]"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  title="Edit party"
                                  onClick={() => startEditParty(p)}
                                  className="btn-secondary p-1.5 rounded-lg"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  title="Delete party"
                                  onClick={() => handleDeleteIds([id])}
                                  className="btn-secondary p-1.5 rounded-lg text-rose-300"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="p3-table min-w-[720px] text-xs">
              <thead>
                <tr>
                  <th className="w-10">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all visible items"
                      className="rounded border-slate-500"
                    />
                  </th>
                  <th>SKU / Code</th>
                  <th>Item Name</th>
                  <th>Unit</th>
                  <th>Min Rate</th>
                  <th>Max Rate</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((it, idx) => {
                  const id = it.id || '';
                  const isEditing = Boolean(id && editItemId === id);

                  return (
                    <tr key={id || idx}>
                      <td>
                        {id && (
                          <input
                            type="checkbox"
                            checked={selectedIds.has(id)}
                            onChange={() => toggleRow(id)}
                            aria-label={`Select ${it.canonical_name}`}
                            className="rounded border-slate-500"
                          />
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input
                            value={eiCode}
                            onChange={(e) => setEiCode(e.target.value)}
                            className="liquid-glass-input w-28 rounded px-2 py-1 font-mono text-xs"
                          />
                        ) : (
                          <span className="font-mono text-slate-300">{it.item_code || '—'}</span>
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input
                            value={eiName}
                            onChange={(e) => setEiName(e.target.value)}
                            className="liquid-glass-input w-full rounded px-2 py-1 text-xs"
                          />
                        ) : (
                          <span className="font-semibold text-white">{it.canonical_name}</span>
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input
                            value={eiUnit}
                            onChange={(e) => setEiUnit(e.target.value)}
                            className="liquid-glass-input w-20 rounded px-2 py-1 font-mono text-xs"
                          />
                        ) : (
                          <span className="font-mono text-slate-300">{it.default_unit || 'KG'}</span>
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input
                            type="number"
                            value={eiMinRate}
                            onChange={(e) => setEiMinRate(e.target.value)}
                            className="liquid-glass-input w-24 rounded px-2 py-1 text-xs"
                          />
                        ) : (
                          <span className="tabular-nums text-slate-300">{it.min_rate ?? '—'}</span>
                        )}
                      </td>
                      <td>
                        {isEditing ? (
                          <input
                            type="number"
                            value={eiMaxRate}
                            onChange={(e) => setEiMaxRate(e.target.value)}
                            className="liquid-glass-input w-24 rounded px-2 py-1 text-xs"
                          />
                        ) : (
                          <span className="tabular-nums text-slate-300">{it.max_rate ?? '—'}</span>
                        )}
                      </td>
                      <td className="text-right">
                        {id && (
                          <div className="inline-flex items-center gap-1.5">
                            {isEditing ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => saveEditItem(it)}
                                  className="glass-btn-primary px-2.5 py-1 rounded text-[11px] inline-flex items-center gap-1"
                                >
                                  {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditItemId(null)}
                                  className="btn-secondary px-2 py-1 rounded text-[11px]"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  title="Edit item"
                                  onClick={() => startEditItem(it)}
                                  className="btn-secondary p-1.5 rounded-lg"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  title="Delete item"
                                  onClick={() => handleDeleteIds([id])}
                                  className="btn-secondary p-1.5 rounded-lg text-rose-300"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
