import React, { useState } from 'react';
import { 
  FileSpreadsheet, 
  ExternalLink, 
  RefreshCw, 
  Plus, 
  Edit3, 
  Check, 
  Trash2, 
  Workflow, 
  Code2, 
  CheckCircle2, 
  AlertCircle,
  Sparkles,
  Search,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { SheetConfig } from '../types';
import { OrderPreviewRow } from '../lib/supabase';
import { FileDropZone } from './FileDropZone';

interface GoogleSheetsManagerProps {
  sheets: SheetConfig[];
  onUpdateSheet: (id: string, updates: Partial<SheetConfig>) => void;
  onAddSheet: (sheet: SheetConfig) => void;
  onDeleteSheet: (id: string) => void;
  onTriggerSync: (sheetId?: string) => Promise<{ success: boolean; message: string }>;
  onAutoIngest: (newFiles: SheetConfig[]) => Promise<{ success: boolean; message: string }>;
  onStartPrediction: () => Promise<void>;
  isSyncing: boolean;
  isPredicting: boolean;
  n8nWebhookUrl: string;
  orgSlug: string;
  ordersInDbCount: number;
  customersInDbCount: number;
  predictionsInDbCount: number;
  ordersPreview: OrderPreviewRow[];
}

export const GoogleSheetsManager: React.FC<GoogleSheetsManagerProps> = ({
  sheets,
  onUpdateSheet,
  onAddSheet,
  onDeleteSheet,
  onTriggerSync,
  onAutoIngest,
  onStartPrediction,
  isSyncing,
  isPredicting,
  n8nWebhookUrl,
  orgSlug,
  ordersInDbCount,
  customersInDbCount,
  predictionsInDbCount,
  ordersPreview
}) => {
  const [editingSheetId, setEditingSheetId] = useState<string | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<{ success: boolean; message: string } | null>(null);
  const [orderSearch, setOrderSearch] = useState('');
  const [ordersPage, setOrdersPage] = useState(1);
  const ORDERS_PER_PAGE = 25;

  const hasAnyOrderAmount = ordersPreview.some(r => r.totalAmount > 0);
  const filteredOrders = ordersPreview.filter(row => {
    if (!orderSearch.trim()) return true;
    const q = orderSearch.toLowerCase();
    return (
      row.customerName.toLowerCase().includes(q) ||
      row.orderDate.toLowerCase().includes(q) ||
      row.productName.toLowerCase().includes(q)
    );
  });
  const totalOrderPages = Math.max(1, Math.ceil(filteredOrders.length / ORDERS_PER_PAGE));
  const safeOrderPage = Math.min(ordersPage, totalOrderPages);
  const paginatedOrders = filteredOrders.slice(
    (safeOrderPage - 1) * ORDERS_PER_PAGE,
    safeOrderPage * ORDERS_PER_PAGE
  );

  // Form state for editing
  const [editUrl, setEditUrl] = useState('');
  const [editTab, setEditTab] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editCols, setEditCols] = useState('');

  const handleStartEdit = (sheet: SheetConfig) => {
    setEditingSheetId(sheet.id);
    setEditUrl(sheet.url);
    setEditTab(sheet.tabName);
    setEditDesc(sheet.description);
    setEditCols(sheet.columnDetails);
  };

  const handleSaveEdit = (sheetId: string) => {
    onUpdateSheet(sheetId, {
      url: editUrl,
      tabName: editTab,
      description: editDesc,
      columnDetails: editCols,
      lastSyncedAt: 'Just now'
    });
    setEditingSheetId(null);
  };

  const handleTriggerAll = async () => {
    const res = await onTriggerSync();
    setSyncFeedback(res);
    setTimeout(() => setSyncFeedback(null), 6000);
  };

  return (
    <div className="space-y-5">
      {/* Top Banner */}
      <div className="p-5 rounded-2xl liquid-glass border border-white/10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
              <FileSpreadsheet className="w-5 h-5 text-cyan-400" />
            </div>
            <div>
              <h3 className="section-title">Connected Google Sheets &amp; Column Schemas</h3>
              <p className="helper-text">
                Data sources powering the CRR reorder pipeline, run-rate calculations, and contact routing
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          <button
            onClick={handleTriggerAll}
            disabled={isSyncing}
            className="btn-secondary flex-1 md:flex-none min-h-[40px] px-4 py-2 text-xs font-semibold text-cyan-300 border-cyan-500/30"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Ingesting Data...' : '1. Ingest Data to Supabase'}</span>
          </button>

          <button
            onClick={onStartPrediction}
            disabled={isPredicting}
            className="flex-1 md:flex-none min-h-[40px] flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold glass-btn-primary"
          >
            <Sparkles className={`w-3.5 h-3.5 ${isPredicting ? 'animate-spin' : ''}`} />
            <span>{isPredicting ? 'Predicting...' : '2. Start Prediction'}</span>
          </button>
        </div>
      </div>

      {/* Live Supabase Sync Visibility Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl liquid-glass-card border border-white/10 flex items-center justify-between gap-3">
          <div>
            <span className="text-xs text-slate-400 block">Customers in Supabase</span>
            <span className="text-lg font-black text-white tabular-nums">{customersInDbCount}</span>
          </div>
          <span className="badge font-mono bg-purple-500/15 text-purple-300 border-purple-500/30">
            crr_customers
          </span>
        </div>
        <div className="p-4 rounded-2xl liquid-glass-card border border-white/10 flex items-center justify-between gap-3">
          <div>
            <span className="text-xs text-slate-400 block">Orders Synced in Supabase</span>
            <span className="text-lg font-black text-cyan-300 tabular-nums">{ordersInDbCount}</span>
          </div>
          <span className="badge font-mono bg-cyan-500/15 text-cyan-300 border-cyan-500/30 truncate max-w-[140px]">
            org_{orgSlug}_orders
          </span>
        </div>
        <div className="p-4 rounded-2xl liquid-glass-card border border-white/10 flex items-center justify-between gap-3">
          <div>
            <span className="text-xs text-slate-400 block">AI Predictions Generated</span>
            <span className="text-lg font-black text-emerald-300 tabular-nums">{predictionsInDbCount}</span>
          </div>
          <span className="badge font-mono bg-emerald-500/15 text-emerald-300 border-emerald-500/30 truncate max-w-[140px]">
            org_{orgSlug}_predictions
          </span>
        </div>
      </div>

      {syncFeedback && (
        <div className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 animate-in fade-in ${
          syncFeedback.success
            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
            : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
        }`}>
          {syncFeedback.success ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
          )}
          <span>{syncFeedback.message}</span>
        </div>
      )}

      {/* Drag & Drop CSV / Excel / PDF Upload */}
      <div className="p-5 rounded-2xl liquid-glass border border-white/10">
        <FileDropZone
          compact
          onFilesParsed={async (newFiles) => {
            setSyncFeedback(null);
            newFiles.forEach((f) => onAddSheet(f));
            const res = await onAutoIngest(newFiles);
            setSyncFeedback(res);
          }}
        />
      </div>

      {/* Sheet Cards */}
      {sheets.length === 0 ? (
        <div className="empty-state space-y-2">
          <p className="text-sm font-semibold text-white">No sheets or files connected yet</p>
          <p className="helper-text max-w-md mx-auto">
            Upload a CSV or Excel ledger above, or launch the guided tour to connect Google Sheets.
          </p>
        </div>
      ) : (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {sheets.map((sheet, index) => {
          const isEditing = editingSheetId === sheet.id;

          return (
            <div 
              key={sheet.id}
              className="p-5 rounded-2xl liquid-glass-card border border-white/15 space-y-4 relative flex flex-col justify-between"
            >
              <div className="space-y-3">
                {/* Header */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 h-6 rounded-lg bg-cyan-400/20 text-cyan-300 flex items-center justify-center text-xs font-bold border border-cyan-400/30 shrink-0">
                      {index + 1}
                    </span>
                    <div>
                      <h4 className="text-sm font-bold text-white flex flex-wrap items-center gap-2">
                        <span>{sheet.name}</span>
                        {sheet.type === 'previous_orders' && (
                          <span className="badge bg-cyan-500/15 text-cyan-300 border-cyan-500/30">
                            ORDERS
                          </span>
                        )}
                        {sheet.type === 'customer_contacts' && (
                          <span className="badge bg-purple-500/15 text-purple-300 border-purple-500/30">
                            CONTACTS
                          </span>
                        )}
                        {sheet.type === 'custom' && (
                          <span className="badge bg-emerald-500/15 text-emerald-300 border-emerald-500/30">
                            CUSTOM
                          </span>
                        )}
                      </h4>
                      <span className="text-xs text-slate-400">Tab: <strong className="text-slate-200">{sheet.tabName}</strong></span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1">
                    {sheet.url && (
                      <a
                        href={sheet.url}
                        target="_blank"
                        rel="noreferrer"
                        title="Open in Google Sheets"
                        aria-label="Open in Google Sheets"
                        className="min-w-[36px] min-h-[36px] p-2 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-white/10 transition-colors flex items-center justify-center"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    )}
                    <button
                      onClick={() => isEditing ? setEditingSheetId(null) : handleStartEdit(sheet)}
                      title="Edit Sheet Mapping"
                      aria-label="Edit Sheet Mapping"
                      className="min-w-[36px] min-h-[36px] p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors flex items-center justify-center"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    {sheet.type === 'custom' && (
                      <button
                        onClick={() => onDeleteSheet(sheet.id)}
                        title="Delete Custom Sheet"
                        aria-label="Delete Custom Sheet"
                        className="min-w-[36px] min-h-[36px] p-2 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors flex items-center justify-center"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Normal view vs Edit View */}
                {!isEditing ? (
                  <>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {sheet.description}
                    </p>

                    {/* Columns breakdown */}
                    <div className="space-y-1.5">
                      <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider block">
                        Mapped Column Details:
                      </span>
                      <div className="p-3 rounded-xl bg-black/30 border border-white/5 font-mono text-xs text-cyan-200/90 whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto">
                        {sheet.columnDetails}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="space-y-3 pt-2 text-xs">
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">Google Sheet URL</label>
                      <input
                        type="url"
                        value={editUrl}
                        onChange={(e) => setEditUrl(e.target.value)}
                        placeholder="https://docs.google.com/spreadsheets/d/..."
                        className="w-full min-h-[40px] px-3 py-2 rounded-xl liquid-glass-input font-mono text-xs"
                      />
                      <p className="helper-text mt-1">Paste the full spreadsheet link shared with the sync service.</p>
                    </div>
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">Tab Name</label>
                      <input
                        type="text"
                        value={editTab}
                        onChange={(e) => setEditTab(e.target.value)}
                        placeholder="e.g., Orders_History"
                        className="w-full min-h-[40px] px-3 py-2 rounded-xl liquid-glass-input text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">Dataset Description</label>
                      <input
                        type="text"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        placeholder="Describe what records this sheet contains"
                        className="w-full min-h-[40px] px-3 py-2 rounded-xl liquid-glass-input text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">Columns Contained</label>
                      <textarea
                        rows={3}
                        value={editCols}
                        onChange={(e) => setEditCols(e.target.value)}
                        placeholder="List column names and formats (e.g., Order_Date, Customer_Name, Qty)"
                        className="w-full px-3 py-2 rounded-xl liquid-glass-input font-mono text-xs"
                      />
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        onClick={() => setEditingSheetId(null)}
                        className="btn-ghost min-h-[40px] px-3.5 py-2 text-xs"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => handleSaveEdit(sheet.id)}
                        className="glass-btn-primary min-h-[40px] px-4 py-2 rounded-xl text-xs"
                      >
                        Save Changes
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Card Footer Status */}
              <div className="pt-3 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
                <div className="flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${sheet.status === 'connected' ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'}`} />
                  <span>Rows: <strong className="text-slate-200 tabular-nums">{sheet.rowCount || 0}</strong></span>
                </div>
                <span className={sheet.status === 'connected' ? 'text-emerald-300 font-medium' : 'text-amber-300 font-medium'}>
                  {sheet.status === 'connected' ? `Synced ✓ (${sheet.lastSyncedAt || 'Live'})` : 'Pending Sync — Click Step 1 above'}
                </span>
              </div>
            </div>
          );
        })}
      </div>
      )}

      {/* Live Supabase Orders Data Preview */}
      <div className="p-5 rounded-2xl liquid-glass border border-white/10 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="section-title">
              Live Data in Supabase (<code className="text-cyan-300">org_{orgSlug}_orders</code>)
            </h3>
            <p className="helper-text">
              Showing {filteredOrders.length === 0 ? 0 : (safeOrderPage - 1) * ORDERS_PER_PAGE + 1}–{Math.min(safeOrderPage * ORDERS_PER_PAGE, filteredOrders.length)} of {filteredOrders.length} loaded historical orders ({ordersInDbCount} total in Supabase)
            </p>
          </div>
          <div className="flex items-center gap-2">
            {ordersPreview.length > 0 && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
                <input
                  type="text"
                  value={orderSearch}
                  onChange={(e) => {
                    setOrderSearch(e.target.value);
                    setOrdersPage(1);
                  }}
                  placeholder="Filter customer, date, product..."
                  className="pl-8 pr-3 py-1.5 rounded-lg liquid-glass-input text-xs w-56"
                />
              </div>
            )}
            <span className="badge bg-cyan-500/15 text-cyan-300 border-cyan-500/30 tabular-nums">
              {ordersInDbCount} Total Rows
            </span>
          </div>
        </div>

        {isSyncing && ordersPreview.length === 0 ? (
          <div className="space-y-2 animate-pulse" aria-busy="true">
            <div className="h-9 rounded-lg bg-white/10" />
            <div className="h-9 rounded-lg bg-white/5" />
            <div className="h-9 rounded-lg bg-white/5" />
          </div>
        ) : ordersPreview.length === 0 ? (
          <div className="empty-state">
            No orders synced to Supabase yet for <strong>org_{orgSlug}_orders</strong>. Drop a CSV/Excel/PDF file above or click <strong>1. Ingest Data to Supabase</strong>.
          </div>
        ) : (
          <>
          <div className="overflow-x-auto max-h-[520px] rounded-xl border border-white/10">
            <table className="w-full text-left text-xs text-slate-300 glass-table-sticky">
              <thead className="bg-[#0f172a] text-xs uppercase tracking-wider text-slate-400 border-b border-white/10">
                <tr>
                  <th className="py-2.5 px-3">Customer / Party</th>
                  <th className="py-2.5 px-3">Order Date</th>
                  <th className="py-2.5 px-3">Product / Source</th>
                  <th className="py-2.5 px-3 text-right">Quantity</th>
                  {hasAnyOrderAmount && <th className="py-2.5 px-3 text-right">Amount</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {paginatedOrders.map((row) => (
                  <tr key={row.id} className="hover:bg-white/[0.04] transition-colors">
                    <td className="py-2.5 px-3 font-medium text-white">{row.customerName}</td>
                    <td className="py-2.5 px-3 font-mono text-cyan-300">{row.orderDate}</td>
                    <td className="py-2.5 px-3 text-slate-300 truncate max-w-[220px]">{row.productName}</td>
                    <td className="py-2.5 px-3 text-right font-semibold text-emerald-300 tabular-nums">
                      {row.quantity} {row.quantityUnit}
                    </td>
                    {hasAnyOrderAmount && (
                      <td className="py-2.5 px-3 text-right text-slate-300 tabular-nums">
                        {row.totalAmount > 0 ? row.totalAmount.toLocaleString() : '-'}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totalOrderPages > 1 && (
            <div className="pt-2 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={safeOrderPage <= 1}
                onClick={() => setOrdersPage(p => Math.max(1, p - 1))}
                className="btn-secondary px-3 py-1.5 text-xs flex items-center gap-1 disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <span className="text-xs text-slate-300 font-medium tabular-nums">
                Page {safeOrderPage} of {totalOrderPages} ({filteredOrders.length} orders)
              </span>
              <button
                type="button"
                disabled={safeOrderPage >= totalOrderPages}
                onClick={() => setOrdersPage(p => Math.min(totalOrderPages, p + 1))}
                className="btn-secondary px-3 py-1.5 text-xs flex items-center gap-1 disabled:opacity-40"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          </>
        )}
      </div>
    </div>
  );
};
