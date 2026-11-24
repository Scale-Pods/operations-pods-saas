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
  AlertCircle 
} from 'lucide-react';
import { SheetConfig } from '../types';

interface GoogleSheetsManagerProps {
  sheets: SheetConfig[];
  onUpdateSheet: (id: string, updates: Partial<SheetConfig>) => void;
  onAddSheet: (sheet: SheetConfig) => void;
  onDeleteSheet: (id: string) => void;
  onTriggerSync: (sheetId?: string) => Promise<void>;
  isSyncing: boolean;
  n8nWebhookUrl: string;
}

export const GoogleSheetsManager: React.FC<GoogleSheetsManagerProps> = ({
  sheets,
  onUpdateSheet,
  onAddSheet,
  onDeleteSheet,
  onTriggerSync,
  isSyncing,
  n8nWebhookUrl
}) => {
  const [editingSheetId, setEditingSheetId] = useState<string | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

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
    await onTriggerSync();
    setSyncFeedback('n8n Sheet synchronization triggered successfully!');
    setTimeout(() => setSyncFeedback(null), 4000);
  };

  return (
    <div className="space-y-5">
      {/* Top Banner */}
      <div className="p-4 rounded-2xl liquid-glass border border-white/10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
              <FileSpreadsheet className="w-5 h-5 text-cyan-400" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Connected Google Sheets & Column Schemas</h2>
              <p className="text-xs text-slate-400">
                Data sources powering the CRR reorder pipeline, run-rate calculations, and contact routing
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto">
          <button
            onClick={handleTriggerAll}
            disabled={isSyncing}
            className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-all shadow-glass"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
            <span>{isSyncing ? 'Syncing via n8n...' : 'Trigger n8n Resync'}</span>
          </button>
        </div>
      </div>

      {syncFeedback && (
        <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2 animate-in fade-in">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{syncFeedback}</span>
        </div>
      )}

      {/* Sheet Cards */}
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
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-cyan-400/20 text-cyan-300 flex items-center justify-center text-xs font-bold border border-cyan-400/30">
                      {index + 1}
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-white flex items-center gap-2">
                        {sheet.name}
                        {sheet.type === 'previous_orders' && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-cyan-500/15 text-cyan-300 font-semibold border border-cyan-500/30">
                            ORDERS
                          </span>
                        )}
                        {sheet.type === 'customer_contacts' && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-purple-500/15 text-purple-300 font-semibold border border-purple-500/30">
                            CONTACTS
                          </span>
                        )}
                        {sheet.type === 'custom' && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-300 font-semibold border border-emerald-500/30">
                            CUSTOM
                          </span>
                        )}
                      </h3>
                      <span className="text-[11px] text-slate-400">Tab: <strong className="text-slate-200">{sheet.tabName}</strong></span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {sheet.url && (
                      <a
                        href={sheet.url}
                        target="_blank"
                        rel="noreferrer"
                        title="Open in Google Sheets"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-300 hover:bg-white/10 transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    )}
                    <button
                      onClick={() => isEditing ? setEditingSheetId(null) : handleStartEdit(sheet)}
                      title="Edit Sheet Mapping"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    {sheet.type === 'custom' && (
                      <button
                        onClick={() => onDeleteSheet(sheet.id)}
                        title="Delete Custom Sheet"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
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
                      <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider block">
                        Mapped Column Details:
                      </span>
                      <div className="p-3 rounded-xl bg-black/30 border border-white/5 font-mono text-[11px] text-cyan-200/90 whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto">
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
                        className="w-full px-3 py-2 rounded-xl liquid-glass-input font-mono text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">Tab Name</label>
                      <input
                        type="text"
                        value={editTab}
                        onChange={(e) => setEditTab(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl liquid-glass-input text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">Dataset Description</label>
                      <input
                        type="text"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl liquid-glass-input text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">Columns Contained</label>
                      <textarea
                        rows={3}
                        value={editCols}
                        onChange={(e) => setEditCols(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl liquid-glass-input font-mono text-xs"
                      />
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        onClick={() => setEditingSheetId(null)}
                        className="px-3 py-1.5 rounded-lg text-slate-400 hover:text-white"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => handleSaveEdit(sheet.id)}
                        className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
                      >
                        Save Changes
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Card Footer Status */}
              <div className="pt-3 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-400">
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span>Rows: <strong className="text-slate-200">{sheet.rowCount || 0}</strong></span>
                </div>
                <span>Last sync: {sheet.lastSyncedAt || 'Active'}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
