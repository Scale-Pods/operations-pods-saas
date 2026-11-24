import React, { useState } from 'react';
import { X, Database, Workflow, Check, Copy, Download, Code2, Zap, ShieldCheck } from 'lucide-react';
import { SUPABASE_SQL_SCHEMA } from '../lib/supabaseSchema';
import { N8N_WORKFLOW_TEMPLATE } from '../lib/n8nWorkflowTemplate';
import { saveSupabaseConfig, getStoredSupabaseConfig } from '../lib/supabase';

interface IntegrationsModalProps {
  isOpen: boolean;
  onClose: () => void;
  n8nWebhookUrl: string;
  onUpdateN8nUrl: (url: string) => void;
}

export const IntegrationsModal: React.FC<IntegrationsModalProps> = ({
  isOpen,
  onClose,
  n8nWebhookUrl,
  onUpdateN8nUrl
}) => {
  if (!isOpen) return null;

  const [activeTab, setActiveTab] = useState<'config' | 'sql' | 'n8n'>('config');
  const storedConfig = getStoredSupabaseConfig();
  const [supabaseUrl, setSupabaseUrl] = useState(storedConfig.url);
  const [supabaseKey, setSupabaseKey] = useState(storedConfig.anonKey);
  const [localWebhook, setLocalWebhook] = useState(n8nWebhookUrl);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);
  const [copiedN8n, setCopiedN8n] = useState(false);

  const handleSave = () => {
    saveSupabaseConfig(supabaseUrl, supabaseKey);
    onUpdateN8nUrl(localWebhook);
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 3000);
  };

  const copySql = () => {
    navigator.clipboard.writeText(SUPABASE_SQL_SCHEMA);
    setCopiedSql(true);
    setTimeout(() => setCopiedSql(false), 2500);
  };

  const copyN8n = () => {
    navigator.clipboard.writeText(JSON.stringify(N8N_WORKFLOW_TEMPLATE, null, 2));
    setCopiedN8n(true);
    setTimeout(() => setCopiedN8n(false), 2500);
  };

  const downloadN8nJson = () => {
    const blob = new Blob([JSON.stringify(N8N_WORKFLOW_TEMPLATE, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'operations-pod-crr-n8n-workflow.json';
    a.click();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
      <div className="relative w-full max-w-3xl liquid-glass rounded-2xl border border-white/20 shadow-glass-lg overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Top accent */}
        <div className="h-1.5 w-full bg-gradient-to-r from-cyan-400 via-blue-500 to-emerald-400" />

        {/* Header */}
        <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-xl bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
              <Database className="w-5 h-5 text-cyan-400" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Supabase & n8n Automation Engine</h2>
              <p className="text-xs text-slate-400">Database schemas, webhooks, and Google Sheet sync configuration</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab switcher */}
        <div className="px-6 py-2.5 border-b border-white/10 bg-[#0d1322]/60 flex gap-2 text-xs">
          <button
            onClick={() => setActiveTab('config')}
            className={`px-3 py-1.5 rounded-xl font-semibold transition-all ${
              activeTab === 'config' ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/30' : 'text-slate-400 hover:text-white'
            }`}
          >
            Connection Keys & Webhooks
          </button>
          <button
            onClick={() => setActiveTab('sql')}
            className={`px-3 py-1.5 rounded-xl font-semibold transition-all ${
              activeTab === 'sql' ? 'bg-purple-500/20 text-purple-300 border border-purple-400/30' : 'text-slate-400 hover:text-white'
            }`}
          >
            Supabase SQL Schema
          </button>
          <button
            onClick={() => setActiveTab('n8n')}
            className={`px-3 py-1.5 rounded-xl font-semibold transition-all ${
              activeTab === 'n8n' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30' : 'text-slate-400 hover:text-white'
            }`}
          >
            n8n Workflow Template JSON
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-4 flex-1 text-slate-200 text-xs">
          {activeTab === 'config' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              {savedSuccess && (
                <div className="p-3 rounded-xl bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-400" />
                  <span>Configuration saved successfully to local state and client!</span>
                </div>
              )}

              <div className="p-4 rounded-xl liquid-glass-card border border-white/10 space-y-3">
                <h3 className="font-bold text-white text-sm flex items-center gap-2">
                  <Database className="w-4 h-4 text-cyan-400" />
                  Supabase Project Credentials
                </h3>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Supabase URL</label>
                  <input
                    type="url"
                    value={supabaseUrl}
                    onChange={(e) => setSupabaseUrl(e.target.value)}
                    placeholder="https://your-project.supabase.co"
                    className="w-full px-3.5 py-2 rounded-xl liquid-glass-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Supabase Anon Public Key</label>
                  <input
                    type="password"
                    value={supabaseKey}
                    onChange={(e) => setSupabaseKey(e.target.value)}
                    placeholder="eyJhbGciOiJIUzI1NiIsIn..."
                    className="w-full px-3.5 py-2 rounded-xl liquid-glass-input font-mono text-xs"
                  />
                </div>
              </div>

              <div className="p-4 rounded-xl liquid-glass-card border border-white/10 space-y-3">
                <h3 className="font-bold text-white text-sm flex items-center gap-2">
                  <Workflow className="w-4 h-4 text-emerald-400" />
                  n8n Google Sheets Sync Webhook
                </h3>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Webhook URL</label>
                  <input
                    type="url"
                    value={localWebhook}
                    onChange={(e) => setLocalWebhook(e.target.value)}
                    placeholder="https://n8n.yourdomain.com/webhook/crr-sync-sheets"
                    className="w-full px-3.5 py-2 rounded-xl liquid-glass-input font-mono text-xs"
                  />
                </div>
              </div>

              <button
                onClick={handleSave}
                className="px-5 py-2.5 rounded-xl text-xs font-bold glass-btn-primary"
              >
                Save Integration Settings
              </button>
            </div>
          )}

          {activeTab === 'sql' && (
            <div className="space-y-3 animate-in fade-in duration-200">
              <div className="flex justify-between items-center">
                <p className="text-slate-300">Run this SQL script in your Supabase SQL Editor to build all tables:</p>
                <button
                  onClick={copySql}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500/20 text-cyan-300 border border-cyan-400/30 flex items-center gap-1.5 hover:bg-cyan-500/30"
                >
                  {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedSql ? 'Copied to Clipboard' : 'Copy SQL'}</span>
                </button>
              </div>
              <pre className="p-4 rounded-xl bg-black/40 border border-white/10 font-mono text-[11px] text-cyan-200/90 overflow-x-auto max-h-[50vh]">
                {SUPABASE_SQL_SCHEMA}
              </pre>
            </div>
          )}

          {activeTab === 'n8n' && (
            <div className="space-y-3 animate-in fade-in duration-200">
              <div className="flex justify-between items-center">
                <p className="text-slate-300">Import this JSON into n8n to instantly create the Google Sheets + CRR workflow:</p>
                <div className="flex items-center gap-2">
                  <button
                    onClick={downloadN8nJson}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold liquid-glass-interactive text-slate-200 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Download JSON</span>
                  </button>
                  <button
                    onClick={copyN8n}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 flex items-center gap-1.5 hover:bg-emerald-500/30"
                  >
                    {copiedN8n ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedN8n ? 'Copied JSON' : 'Copy JSON'}</span>
                  </button>
                </div>
              </div>
              <pre className="p-4 rounded-xl bg-black/40 border border-white/10 font-mono text-[11px] text-emerald-200/90 overflow-x-auto max-h-[50vh]">
                {JSON.stringify(N8N_WORKFLOW_TEMPLATE, null, 2)}
              </pre>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-white/10 bg-[#0d1322]/80 flex justify-end">
          <button onClick={onClose} className="px-4 py-1.5 rounded-xl text-xs text-slate-400 hover:text-white">
            Close
          </button>
        </div>

      </div>
    </div>
  );
};
