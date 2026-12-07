import React, { useState } from 'react';
import {
  FileSpreadsheet,
  Sparkles,
  Plus,
  Trash2,
  ArrowRight,
  ArrowLeft,
  Info,
  Database,
  CheckCircle2,
  X,
  Link2
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { SheetConfig, OnboardingData } from '../types';
import { sanitizeOrgSlug, getOrgTableNames } from '../lib/supabase';
import { FileDropZone } from './FileDropZone';

interface OnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onComplete: (data: OnboardingData) => Promise<void> | void;
  initialSheets: SheetConfig[];
}

const SALES_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;

const DEFAULT_TOUCHPOINTS = [
  {
    day: 'Day 0',
    title: 'Initial Predictive Outreach',
    channel: 'AI Voice Call / WhatsApp',
    desc: 'Checks customer inventory status, acknowledges regular purchase cycle, and captures immediate purchase interest.'
  },
  {
    day: 'Day 1',
    title: 'Catalog & Spot Inquiries',
    channel: 'WhatsApp / Portal Link',
    desc: 'Delivers dynamic link for buyer to select required items/quantities, triggering an instant salesperson alert.'
  },
  {
    day: 'Day 3',
    title: 'Commercial Rate Quote Dispatch',
    channel: 'WhatsApp PDF + Email',
    desc: 'Once the salesperson inputs rates, system generates a branded quotation and delivers it with a price lock.'
  },
  {
    day: 'Day 6',
    title: 'Pre-Expiry Check-In & Final Touchpoint',
    channel: 'AI Voice / WhatsApp Reminder',
    desc: 'Follow-up before quotation expires or order window lapses to secure replenishment order.'
  }
];

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  onClose,
  onComplete,
  initialSheets
}) => {
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [isLaunching, setIsLaunching] = useState(false);

  // Step 1: Organization profile state
  const [orgName, setOrgName] = useState('');
  const [customSlug, setCustomSlug] = useState('');
  const [industry, setIndustry] = useState('');
  const [currency, setCurrency] = useState('USD ($)');
  const [predictionWindowDays, setPredictionWindowDays] = useState(7);
  const [primarySalesContact, setPrimarySalesContact] = useState('');
  const [salesEmail, setSalesEmail] = useState('');
  const [salesEmailTouched, setSalesEmailTouched] = useState(false);
  const [channels, setChannels] = useState({
    email: true,
    whatsapp: true,
    voice: true
  });

  const effectiveOrgSlug = sanitizeOrgSlug(customSlug || orgName || 'my_company');
  const previewTables = getOrgTableNames(effectiveOrgSlug);
  const trimmedSalesEmail = salesEmail.trim();
  const isSalesEmailValid = SALES_EMAIL_REGEX.test(trimmedSalesEmail);
  const showSalesEmailError = (salesEmailTouched || salesEmail.length > 0) && !isSalesEmailValid;

  // Step 2: Multiple uploaded files & optional Google Sheet URLs
  const [uploadedSources, setUploadedSources] = useState<SheetConfig[]>(initialSheets || []);
  const [showGoogleSheetAdd, setShowGoogleSheetAdd] = useState(false);
  const [gsName, setGsName] = useState('');
  const [gsUrl, setGsUrl] = useState('');
  const [gsTab, setGsTab] = useState('Sheet1');
  const [gsType, setGsType] = useState<'previous_orders' | 'customer_contacts' | 'custom'>('previous_orders');
  const [gsDesc, setGsDesc] = useState('');

  // Step 3: Editable touchpoints
  const [touchpoints, setTouchpoints] = useState(DEFAULT_TOUCHPOINTS);

  if (!isOpen) return null;

  const handleUpdateSource = (id: string, updates: Partial<SheetConfig>) => {
    setUploadedSources(prev => prev.map(s => (s.id === id ? { ...s, ...updates } : s)));
  };

  const handleRemoveSource = (id: string) => {
    setUploadedSources(prev => prev.filter(s => s.id !== id));
  };

  const handleAddGoogleSheet = () => {
    if (!gsUrl.trim()) return;
    const newSheet: SheetConfig = {
      id: `gs-${Date.now()}`,
      type: gsType,
      sourceKind: 'google_sheet',
      name: gsName.trim() || 'Google Sheet Source',
      url: gsUrl.trim(),
      tabName: gsTab.trim() || 'Sheet1',
      description: gsDesc.trim(),
      columnDetails: 'Auto-detected by Claude AI',
      status: 'pending'
    };
    setUploadedSources(prev => [...prev, newSheet]);
    setGsName('');
    setGsUrl('');
    setGsTab('Sheet1');
    setGsDesc('');
    setShowGoogleSheetAdd(false);
  };

  const handleUpdateTouchpoint = (idx: number, field: string, value: string) => {
    setTouchpoints(prev => prev.map((tp, i) => (i === idx ? { ...tp, [field]: value } : tp)));
  };

  const handleAddTouchpoint = () => {
    setTouchpoints(prev => [
      ...prev,
      {
        day: `Day ${prev.length * 2 + 1}`,
        title: 'Custom Follow-Up',
        channel: 'WhatsApp / Email',
        desc: 'Automated follow-up touchpoint.'
      }
    ]);
  };

  const handleRemoveTouchpoint = (idx: number) => {
    setTouchpoints(prev => prev.filter((_, i) => i !== idx));
  };

  const handleFinish = async () => {
    if (!isSalesEmailValid) {
      setSalesEmailTouched(true);
      setCurrentStep(1);
      return;
    }
    setIsLaunching(true);
    try {
      try {
        confetti({
          particleCount: 90,
          spread: 70,
          origin: { y: 0.6 }
        });
      } catch {
        // safe fallback
      }

      const compiledData: OnboardingData = {
        orgName: orgName.trim() || 'My Organization',
        orgSlug: effectiveOrgSlug,
        industry,
        currency,
        predictionWindowDays,
        primarySalesContact,
        salesEmail,
        sheets: uploadedSources,
        n8nWebhookUrl: '',
        supabaseUrl: '',
        supabaseAnonKey: '',
        channels,
        touchpoints
      };

      await onComplete(compiledData);
    } finally {
      setIsLaunching(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto">
      <div className="relative w-full max-w-4xl my-8 liquid-glass rounded-2xl border border-white/20 shadow-glass-lg overflow-hidden flex flex-col max-h-[92vh]">

        {/* Iridescent Top Accent Strip */}
        <div className="h-1.5 w-full bg-gradient-to-r from-cyan-400 via-blue-500 to-purple-600" />

        {/* Modal Header */}
        <div className="px-6 py-5 border-b border-white/10 flex items-center justify-between bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-300">
              <Sparkles className="w-5 h-5 text-cyan-400" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-white">CRR Engine Setup Wizard</h2>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-cyan-400/20 text-cyan-300 border border-cyan-400/30">
                  Step {currentStep} of 3
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Set up your organization, drop your files for AI analysis, and customize outreach touchpoints
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3-Step Progress Bar */}
        <div className="px-6 py-3 border-b border-white/10 bg-[#0d1322]/60 grid grid-cols-3 gap-2 text-xs">
          {[
            { step: 1, label: '1. Org Baseline' },
            { step: 2, label: '2. Upload Data (AI)' },
            { step: 3, label: '3. Touchpoints & Launch' }
          ].map((item) => (
            <div
              key={item.step}
              onClick={() => {
                if (item.step > 1 && !isSalesEmailValid) {
                  setSalesEmailTouched(true);
                  return;
                }
                setCurrentStep(item.step);
              }}
              className={`cursor-pointer pb-1 text-center font-medium border-b-2 transition-all flex items-center justify-center gap-1.5 ${
                currentStep === item.step
                  ? 'border-cyan-400 text-cyan-300 font-bold'
                  : currentStep > item.step
                  ? 'border-emerald-400 text-emerald-400'
                  : 'border-white/10 text-slate-500 hover:text-slate-300'
              }`}
            >
              {currentStep > item.step ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <span className="w-3.5 h-3.5 rounded-full border border-current text-[9px] flex items-center justify-center font-bold">
                  {item.step}
                </span>
              )}
              <span className="truncate">{item.label}</span>
            </div>
          ))}
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 text-slate-200">

          {/* STEP 1: ORGANIZATION & BASELINE */}
          {currentStep === 1 && (
            <div className="space-y-5 animate-in fade-in duration-300">
              <div className="p-4 rounded-xl liquid-glass-card border border-cyan-500/20 bg-cyan-500/5 flex items-start gap-3">
                <Info className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-300 space-y-1">
                  <p className="font-semibold text-white">Universal Customer Reorder & Prediction Engine</p>
                  <p>
                    Works for any industry. Enter your organization details below—your isolated workspace tables will be created automatically in Supabase.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Organization / Company Name *
                  </label>
                  <input
                    type="text"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="e.g., Acme Distribution Ltd."
                    className="w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Organization Workspace ID (auto-generated)
                  </label>
                  <input
                    type="text"
                    value={customSlug}
                    onChange={(e) => setCustomSlug(e.target.value)}
                    placeholder={sanitizeOrgSlug(orgName || 'my_company')}
                    className="w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Industry / Vertical
                  </label>
                  <input
                    type="text"
                    value={industry}
                    onChange={(e) => setIndustry(e.target.value)}
                    placeholder="e.g., Steel, FMCG, Retail, Pharma, Wholesale"
                    className="w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Operational Currency
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs"
                  >
                    <option value="USD ($)">USD ($) - US Dollar</option>
                    <option value="INR (₹)">INR (₹) - Indian Rupee</option>
                    <option value="EUR (€)">EUR (€) - Euro</option>
                    <option value="AED (د.إ)">AED (د.إ) - UAE Dirham</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Prediction Alert Window (Days)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={predictionWindowDays}
                      onChange={(e) => setPredictionWindowDays(Number(e.target.value))}
                      className="w-24 px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs"
                    />
                    <span className="text-xs text-slate-400">
                      Days before predicted reorder to alert & trigger outreach
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Primary Sales Rep / Notification Email
                  </label>
                  <input
                    type="email"
                    value={salesEmail}
                    onChange={(e) => setSalesEmail(e.target.value)}
                    onBlur={() => setSalesEmailTouched(true)}
                    placeholder="sales@yourcompany.com"
                    className={`w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs ${
                      showSalesEmailError ? 'border border-rose-500/70 focus:border-rose-400' : ''
                    }`}
                  />
                  {showSalesEmailError && (
                    <p className="mt-1 text-[11px] text-rose-400">
                      {!trimmedSalesEmail
                        ? 'Please enter a notification email with a valid domain (e.g. name@company.com).'
                        : 'Enter a valid email address with a domain extension (e.g. name@company.com).'}
                    </p>
                  )}
                </div>
              </div>

              {/* Isolated Tables Preview */}
              <div className="p-3.5 rounded-xl bg-black/30 border border-cyan-500/20 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                    <Database className="w-3.5 h-3.5" />
                    Isolated Organization Data Tables
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">prefix: org_{effectiveOrgSlug}_*</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {Object.values(previewTables).map(tbl => (
                    <span key={tbl} className="px-2 py-0.5 rounded-md bg-cyan-500/10 border border-cyan-500/25 font-mono text-[10px] text-cyan-200">
                      {tbl}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: MULTI-FILE DRAG & DROP + OPTIONAL DESCRIPTION (NO MANUAL TABLES/COLUMNS) */}
          {currentStep === 2 && (
            <div className="space-y-5 animate-in fade-in duration-300">
              <div className="p-4 rounded-xl liquid-glass-card border border-purple-500/25 bg-purple-500/5 flex items-start justify-between gap-3">
                <div className="text-xs text-slate-300 space-y-1">
                  <p className="font-semibold text-white">Drop Your Files — AI Automatically Analyzes Columns & Data</p>
                  <p>
                    Drag and drop multiple <strong>CSV, Excel (.xlsx/.xls), or PDF</strong> files (such as your past orders and customer contacts). No manual column mapping needed.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGoogleSheetAdd(prev => !prev)}
                  className="shrink-0 px-3 py-1.5 rounded-xl text-[11px] font-semibold liquid-glass-interactive text-cyan-300 border border-cyan-400/30 flex items-center gap-1.5"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>+ Google Sheet Link</span>
                </button>
              </div>

              {/* Multi-file Drag & Drop Box */}
              <div className="p-5 rounded-2xl liquid-glass-card border border-cyan-500/25 bg-white/[0.02]">
                <FileDropZone
                  onFilesParsed={(newFiles) => {
                    setUploadedSources(prev => [...prev, ...newFiles]);
                  }}
                />
              </div>

              {/* Optional Google Sheet URL Adder */}
              {showGoogleSheetAdd && (
                <div className="p-4 rounded-2xl liquid-glass-card border border-cyan-500/30 space-y-3 bg-cyan-950/15 animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <FileSpreadsheet className="w-4 h-4 text-cyan-400" />
                      Add Google Sheet URL
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowGoogleSheetAdd(false)}
                      className="text-xs text-slate-400 hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                    <input
                      type="url"
                      value={gsUrl}
                      onChange={(e) => setGsUrl(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      className="md:col-span-2 px-3 py-2 rounded-xl liquid-glass-input font-mono"
                    />
                    <select
                      value={gsType}
                      onChange={(e) => setGsType(e.target.value as any)}
                      className="px-3 py-2 rounded-xl liquid-glass-input"
                    >
                      <option value="previous_orders">Previous Orders</option>
                      <option value="customer_contacts">Customer Contacts</option>
                      <option value="custom">Other / Catalog</option>
                    </select>
                    <input
                      type="text"
                      value={gsName}
                      onChange={(e) => setGsName(e.target.value)}
                      placeholder="Sheet Name (optional)"
                      className="px-3 py-2 rounded-xl liquid-glass-input"
                    />
                    <input
                      type="text"
                      value={gsTab}
                      onChange={(e) => setGsTab(e.target.value)}
                      placeholder="Tab Name (e.g. Sheet1)"
                      className="px-3 py-2 rounded-xl liquid-glass-input"
                    />
                    <button
                      type="button"
                      onClick={handleAddGoogleSheet}
                      className="px-4 py-2 rounded-xl text-xs font-bold glass-btn-primary"
                    >
                      Add Sheet
                    </button>
                  </div>
                  <input
                    type="text"
                    value={gsDesc}
                    onChange={(e) => setGsDesc(e.target.value)}
                    placeholder="Optional short description of what this sheet contains..."
                    className="w-full px-3 py-2 rounded-xl liquid-glass-input text-xs"
                  />
                </div>
              )}

              {/* Uploaded Files List with Optional Short Description Box */}
              {uploadedSources.length > 0 && (
                <div className="space-y-3">
                  <span className="text-xs font-bold text-white block">
                    Queued Files & Sources ({uploadedSources.length})
                  </span>

                  {uploadedSources.map((src) => (
                    <div
                      key={src.id}
                      className="p-4 rounded-2xl liquid-glass-card border border-white/15 space-y-3 bg-white/[0.02]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                            {src.sourceKind || 'sheet'}
                          </span>
                          <span className="text-xs font-bold text-white">
                            {src.fileName || src.name}
                          </span>
                          {src.rowCount ? (
                            <span className="text-[11px] text-emerald-300 font-medium">
                              ({src.rowCount} rows)
                            </span>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-2">
                          <select
                            value={src.type}
                            onChange={(e) => handleUpdateSource(src.id, { type: e.target.value as any })}
                            className="liquid-glass-input px-2.5 py-1 rounded-lg text-[11px]"
                          >
                            <option value="previous_orders">Previous Orders</option>
                            <option value="customer_contacts">Customer Contacts</option>
                            <option value="custom">Other / Catalog</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => handleRemoveSource(src.id)}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                            title="Remove file"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Optional Short Description Box */}
                      <div>
                        <label className="block text-[11px] text-slate-400 mb-1">
                          Short Description (Optional — helps AI understand special notes)
                        </label>
                        <input
                          type="text"
                          value={src.description}
                          onChange={(e) => handleUpdateSource(src.id, { description: e.target.value })}
                          placeholder="e.g., Monthly sales orders from April to August, quantities in boxes..."
                          className="w-full px-3 py-2 rounded-xl liquid-glass-input text-xs"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* STEP 3: EDITABLE REORDER TOUCHPOINTS */}
          {currentStep === 3 && (
            <div className="space-y-5 animate-in fade-in duration-300">
              <div className="p-4 rounded-xl liquid-glass-card border border-cyan-500/20 bg-cyan-500/5 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-white mb-0.5">Editable Reorder Outreach Touchpoints</h3>
                  <p className="text-xs text-slate-300">
                    Customize the timing, channel, and message for each touchpoint. When you launch, your data goes directly to Supabase.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddTouchpoint}
                  className="shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-cyan-300 border border-cyan-400/30 flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Touchpoint</span>
                </button>
              </div>

              <div className="space-y-3">
                {touchpoints.map((tp, idx) => (
                  <div key={idx} className="p-4 rounded-xl liquid-glass-card border border-white/15 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      <input
                        type="text"
                        value={tp.day}
                        onChange={(e) => handleUpdateTouchpoint(idx, 'day', e.target.value)}
                        placeholder="Day 0"
                        className="px-3 py-1.5 rounded-xl liquid-glass-input text-xs font-mono font-bold text-cyan-300"
                      />
                      <input
                        type="text"
                        value={tp.title}
                        onChange={(e) => handleUpdateTouchpoint(idx, 'title', e.target.value)}
                        placeholder="Touchpoint Title"
                        className="sm:col-span-2 px-3 py-1.5 rounded-xl liquid-glass-input text-xs font-semibold text-white"
                      />
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={tp.channel}
                          onChange={(e) => handleUpdateTouchpoint(idx, 'channel', e.target.value)}
                          placeholder="Channel"
                          className="w-full px-3 py-1.5 rounded-xl liquid-glass-input text-xs"
                        />
                        {touchpoints.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveTouchpoint(idx)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
                            title="Remove touchpoint"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                    <input
                      type="text"
                      value={tp.desc}
                      onChange={(e) => handleUpdateTouchpoint(idx, 'desc', e.target.value)}
                      placeholder="What happens at this touchpoint..."
                      className="w-full px-3 py-1.5 rounded-xl liquid-glass-input text-xs text-slate-300"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>

        {/* Modal Footer Controls */}
        <div className="px-6 py-4 border-t border-white/10 bg-[#0d1322]/80 flex items-center justify-between">
          <div>
            {currentStep > 1 && (
              <button
                type="button"
                onClick={() => setCurrentStep(currentStep - 1)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium text-slate-300 hover:text-white liquid-glass-interactive"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Previous
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white"
            >
              Skip for Now
            </button>

            {currentStep < 3 ? (
              <button
                type="button"
                onClick={() => {
                  if (currentStep === 1 && !isSalesEmailValid) {
                    setSalesEmailTouched(true);
                    return;
                  }
                  setCurrentStep(currentStep + 1);
                }}
                className="flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-semibold glass-btn-primary"
              >
                <span>Continue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={isLaunching || !isSalesEmailValid}
                onClick={handleFinish}
                className="flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-cyan-400 via-blue-500 to-emerald-400 text-slate-950 shadow-glass-glow hover:opacity-95 transition-all disabled:opacity-60"
              >
                <Sparkles className={`w-4 h-4 text-slate-950 ${isLaunching ? 'animate-spin' : ''}`} />
                <span>{isLaunching ? 'Saving Directly to Supabase...' : 'Launch & Save to Supabase'}</span>
              </button>
            )}
          </div>
        </div>

      </div>
    </div>
  );
};
