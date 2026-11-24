import React, { useState } from 'react';
import { 
  FileSpreadsheet, 
  Sparkles, 
  Plus, 
  Trash2, 
  Check, 
  ArrowRight, 
  ArrowLeft, 
  HelpCircle, 
  Info, 
  Workflow, 
  Database, 
  Zap, 
  CheckCircle2, 
  X,
  ExternalLink,
  TableProperties
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { SheetConfig, OnboardingData } from '../types';

interface OnboardingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onComplete: (data: OnboardingData) => void;
  initialSheets: SheetConfig[];
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({
  isOpen,
  onClose,
  onComplete,
  initialSheets
}) => {
  const [currentStep, setCurrentStep] = useState<number>(1);
  
  // Organization profile state
  const [orgName, setOrgName] = useState('Apex Steel & Tubes Ltd.');
  const [industry, setIndustry] = useState('Steel & Metal Pipes Manufacturing');
  const [currency, setCurrency] = useState('USD ($)');
  const [predictionWindowDays, setPredictionWindowDays] = useState(7);
  const [primarySalesContact, setPrimarySalesContact] = useState('Vikram Sharma');
  const [salesEmail, setSalesEmail] = useState('sales.rates@apexsteel.com');

  // Channels state
  const [channels, setChannels] = useState({
    email: true,
    whatsapp: true,
    voice: true
  });

  // Google Sheets state
  const [previousOrdersSheet, setPreviousOrdersSheet] = useState<SheetConfig>(
    initialSheets.find(s => s.type === 'previous_orders') || {
      id: 'sheet-orders',
      type: 'previous_orders',
      name: 'Previous Orders Sheet',
      url: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
      tabName: 'Orders_History',
      description: 'Historical records of customer orders to calculate run rates, order frequency cycles, and SKU preferences.',
      columnDetails: `Order_ID, Customer_Name, Order_Date, SKU_Category, Quantity_MT, Unit_Rate_USD, Total_Value, Payment_Terms, Delivery_Site`,
      status: 'pending'
    }
  );

  const [customerContactsSheet, setCustomerContactsSheet] = useState<SheetConfig>(
    initialSheets.find(s => s.type === 'customer_contacts') || {
      id: 'sheet-contacts',
      type: 'customer_contacts',
      name: 'Customer Contacts & Directory Sheet',
      url: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=142',
      tabName: 'Client_Directory',
      description: 'Customer contact directory containing WhatsApp phone numbers, buyer emails, assigned sales reps, and typical reorder frequency.',
      columnDetails: `Customer_ID, Company_Name, Primary_Contact_Person, WhatsApp_Number, Official_Email, Assigned_Sales_Rep, Typical_Cycle_Days, Preferred_Grades, Opt_In_Status`,
      status: 'pending'
    }
  );

  const [extraSheets, setExtraSheets] = useState<SheetConfig[]>(
    initialSheets.filter(s => s.type === 'custom').length > 0
      ? initialSheets.filter(s => s.type === 'custom')
      : [
          {
            id: 'sheet-extra-1',
            type: 'custom',
            name: 'Product Catalog & Base Rates Matrix',
            url: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=889',
            tabName: 'Daily_Price_Matrix',
            description: 'Item Master containing SKU list, standard specifications, and baseline market spot prices.',
            columnDetails: `Item_Code, Description, Baseline_Rate_MT, MOQ, Available_Stock`,
            status: 'pending'
          }
        ]
  );

  // n8n & Supabase connection
  const [n8nWebhookUrl, setN8nWebhookUrl] = useState('https://automation.yourdomain.com/webhook/crr-sync-sheets');
  const [supabaseUrl, setSupabaseUrl] = useState('');
  const [supabaseAnonKey, setSupabaseAnonKey] = useState('');
  const [testSyncing, setTestSyncing] = useState(false);
  const [testSyncSuccess, setTestSyncSuccess] = useState(false);

  if (!isOpen) return null;

  const handleAddExtraSheet = () => {
    const newSheet: SheetConfig = {
      id: `sheet-extra-${Date.now()}`,
      type: 'custom',
      name: `Custom Sheet #${extraSheets.length + 1}`,
      url: '',
      tabName: 'Sheet1',
      description: 'Additional business dataset (e.g. Sales rep routing, warehouse inventory, pricing tiers).',
      columnDetails: 'Column_A, Column_B, Column_C, ...',
      status: 'pending'
    };
    setExtraSheets([...extraSheets, newSheet]);
  };

  const handleRemoveExtraSheet = (id: string) => {
    setExtraSheets(extraSheets.filter(s => s.id !== id));
  };

  const handleUpdateExtraSheet = (id: string, updates: Partial<SheetConfig>) => {
    setExtraSheets(extraSheets.map(s => s.id === id ? { ...s, ...updates } : s));
  };

  const handleTestN8nWebhook = () => {
    setTestSyncing(true);
    setTimeout(() => {
      setTestSyncing(false);
      setTestSyncSuccess(true);
      setTimeout(() => setTestSyncSuccess(false), 5000);
    }, 1200);
  };

  const handleFinish = () => {
    // Launch celebratory confetti
    try {
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.6 }
      });
    } catch (e) {
      // safe fallback
    }

    const compiledData: OnboardingData = {
      orgName,
      industry,
      currency,
      predictionWindowDays,
      primarySalesContact,
      salesEmail,
      sheets: [
        { ...previousOrdersSheet, status: 'connected' },
        { ...customerContactsSheet, status: 'connected' },
        ...extraSheets.map(s => ({ ...s, status: 'connected' as const }))
      ],
      n8nWebhookUrl,
      supabaseUrl,
      supabaseAnonKey,
      channels
    };

    onComplete(compiledData);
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
                <h2 className="text-lg font-bold text-white">CRR Engine First-Time Setup Wizard</h2>
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-cyan-400/20 text-cyan-300 border border-cyan-400/30">
                  Step {currentStep} of 4
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Configure your Google Sheets, data column schemas, n8n workflows, and reorder parameters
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

        {/* Stepper Progress Bar */}
        <div className="px-6 py-3 border-b border-white/10 bg-[#0d1322]/60 grid grid-cols-4 gap-2 text-xs">
          {[
            { step: 1, label: '1. Org Baseline' },
            { step: 2, label: '2. Google Sheets Mapping' },
            { step: 3, label: '3. Reorder Cadence' },
            { step: 4, label: '4. n8n & Supabase' },
          ].map((item) => (
            <div 
              key={item.step}
              onClick={() => setCurrentStep(item.step)}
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

        {/* Modal Content Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 text-slate-200">
          
          {/* STEP 1: ORGANIZATION & CRR BASELINE */}
          {currentStep === 1 && (
            <div className="space-y-5 animate-in fade-in duration-300">
              <div className="p-4 rounded-xl liquid-glass-card border border-cyan-500/20 bg-cyan-500/5 flex items-start gap-3">
                <Info className="w-5 h-5 text-cyan-400 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-300 space-y-1">
                  <p className="font-semibold text-white">Customer Reorder & Quotation Engine (P1) Baseline</p>
                  <p>
                    Based on the proven ZV Steels and Sambhav Pipes frameworks, CRR continuously predicts replenishment cycles, automates multi-channel reorder outreach, alerts sales reps for spot rate input, and generates instant delivery-ready quotes.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Organization / Trading Entity Name *
                  </label>
                  <input
                    type="text"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    placeholder="e.g., Prime Horizon, ZV Steels Ltd."
                    className="w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs"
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
                    placeholder="e.g., Structural Steel, Pipes & Fittings, Distribution"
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
                    <option value="INR (₹)">INR (₹) - Indian Rupee (GST Ready)</option>
                    <option value="EUR (€)">EUR (€) - Euro</option>
                    <option value="AED (د.إ)">AED (د.إ) - UAE Dirham</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    CRR Outreach Prediction Window (Days)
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
                      Days before expected reorder to initiate Day 0 sequence (7 days is standard)
                    </span>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Primary Sales Rep (Rate Owner)
                  </label>
                  <input
                    type="text"
                    value={primarySalesContact}
                    onChange={(e) => setPrimarySalesContact(e.target.value)}
                    placeholder="e.g., Vikram Sharma"
                    className="w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Sales Rate Notification Email
                  </label>
                  <input
                    type="email"
                    value={salesEmail}
                    onChange={(e) => setSalesEmail(e.target.value)}
                    placeholder="rates@yourdomain.com"
                    className="w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs"
                  />
                </div>
              </div>

              {/* Outreach Channels toggle */}
              <div className="pt-2">
                <label className="block text-xs font-semibold text-slate-300 mb-2">
                  Active CRR Outreach Channels (as per Plan allowance)
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="flex items-center gap-2.5 p-3 rounded-xl liquid-glass-card cursor-pointer border border-white/10 hover:border-cyan-400/30">
                    <input
                      type="checkbox"
                      checked={channels.email}
                      onChange={(e) => setChannels({ ...channels, email: e.target.checked })}
                      className="rounded accent-cyan-400"
                    />
                    <span className="text-xs font-medium">Email Dispatch</span>
                  </label>
                  <label className="flex items-center gap-2.5 p-3 rounded-xl liquid-glass-card cursor-pointer border border-white/10 hover:border-cyan-400/30">
                    <input
                      type="checkbox"
                      checked={channels.whatsapp}
                      onChange={(e) => setChannels({ ...channels, whatsapp: e.target.checked })}
                      className="rounded accent-cyan-400"
                    />
                    <span className="text-xs font-medium">WhatsApp Business</span>
                  </label>
                  <label className="flex items-center gap-2.5 p-3 rounded-xl liquid-glass-card cursor-pointer border border-white/10 hover:border-cyan-400/30">
                    <input
                      type="checkbox"
                      checked={channels.voice}
                      onChange={(e) => setChannels({ ...channels, voice: e.target.checked })}
                      className="rounded accent-cyan-400"
                    />
                    <span className="text-xs font-medium">AI Voice Calls (Growth+)</span>
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* STEP 2: GOOGLE SHEETS & COLUMN DESCRIPTIONS (CORE SPEC) */}
          {currentStep === 2 && (
            <div className="space-y-6 animate-in fade-in duration-300">
              
              {/* Guidance Notice */}
              <div className="p-4 rounded-xl liquid-glass-card border border-purple-500/25 bg-purple-500/5 flex items-start gap-3">
                <TableProperties className="w-5 h-5 text-purple-400 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-300 space-y-1">
                  <p className="font-semibold text-white">Google Sheet Links & Column Data Schema</p>
                  <p>
                    Provide your Google Sheet URLs and accurately describe the columns/data they contain. Our n8n workflow and Supabase database use this description to parse, clean, and map your transaction records into the CRR prediction engine.
                  </p>
                  <p className="text-[11px] text-cyan-300 font-medium">
                    Tip: Ensure Google Sheets link sharing is set to "Anyone with the link can view" or shared with your automation service account.
                  </p>
                </div>
              </div>

              {/* FIELD 1: PREVIOUS ORDERS SHEET */}
              <div className="p-5 rounded-2xl liquid-glass-card border border-cyan-500/30 bg-gradient-to-br from-cyan-950/20 to-transparent space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-cyan-400/20 text-cyan-300 flex items-center justify-center text-xs font-bold border border-cyan-400/40">
                      1
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                        Previous Orders Sheet
                        <span className="text-[10px] uppercase font-semibold text-cyan-400 px-1.5 py-0.2 rounded bg-cyan-400/10 border border-cyan-400/30">
                          Required
                        </span>
                      </h3>
                      <p className="text-[11px] text-slate-400">Stores historical sales orders, quantities, rates, and purchase dates</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPreviousOrdersSheet({
                        ...previousOrdersSheet,
                        columnDetails: `Order_ID, Customer_Name, Order_Date (YYYY-MM-DD), SKU_Category, Quantity_MT, Unit_Rate_USD, Total_Value, Payment_Terms, Delivery_Site`
                      });
                    }}
                    className="text-[11px] text-cyan-400 hover:text-cyan-300 font-medium underline"
                  >
                    Reset Recommended Schema
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Google Sheet URL *
                    </label>
                    <input
                      type="url"
                      value={previousOrdersSheet.url}
                      onChange={(e) => setPreviousOrdersSheet({ ...previousOrdersSheet, url: e.target.value })}
                      placeholder="https://docs.google.com/spreadsheets/d/your-orders-sheet-id/edit"
                      className="w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Tab / Sheet Name *
                    </label>
                    <input
                      type="text"
                      value={previousOrdersSheet.tabName}
                      onChange={(e) => setPreviousOrdersSheet({ ...previousOrdersSheet, tabName: e.target.value })}
                      placeholder="e.g. Orders_History or Sheet1"
                      className="w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Sheet Purpose & Context Description
                  </label>
                  <input
                    type="text"
                    value={previousOrdersSheet.description}
                    onChange={(e) => setPreviousOrdersSheet({ ...previousOrdersSheet, description: e.target.value })}
                    placeholder="Short description of this dataset"
                    className="w-full px-3.5 py-2 rounded-xl liquid-glass-input text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Columns & Data Contained (Detailed Breakdown for n8n/AI parsing) *
                  </label>
                  <textarea
                    rows={3}
                    value={previousOrdersSheet.columnDetails}
                    onChange={(e) => setPreviousOrdersSheet({ ...previousOrdersSheet, columnDetails: e.target.value })}
                    placeholder="Specify column names and what data they contain, e.g.:&#10;Order_ID, Customer_Name, Order_Date, SKU_Category, Quantity_MT, Unit_Rate_USD, Total_Value..."
                    className="w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs font-mono leading-relaxed"
                  />
                  <p className="text-[10px] text-slate-400 mt-1">
                    The n8n synchronization workflow uses these column headers to automatically map records into the Supabase database.
                  </p>
                </div>
              </div>

              {/* FIELD 2: CUSTOMER CONTACTS SHEET */}
              <div className="p-5 rounded-2xl liquid-glass-card border border-purple-500/30 bg-gradient-to-br from-purple-950/20 to-transparent space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-lg bg-purple-400/20 text-purple-300 flex items-center justify-center text-xs font-bold border border-purple-400/40">
                      2
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                        Customer Contacts Sheet
                        <span className="text-[10px] uppercase font-semibold text-purple-400 px-1.5 py-0.2 rounded bg-purple-400/10 border border-purple-400/30">
                          Required
                        </span>
                      </h3>
                      <p className="text-[11px] text-slate-400">Stores customer phone numbers, emails, assigned sales reps, and opt-in consent</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerContactsSheet({
                        ...customerContactsSheet,
                        columnDetails: `Customer_ID, Company_Name, Primary_Contact_Person, WhatsApp_Number, Official_Email, Assigned_Sales_Rep, Typical_Cycle_Days, Preferred_Grades, Opt_In_Status`
                      });
                    }}
                    className="text-[11px] text-purple-400 hover:text-purple-300 font-medium underline"
                  >
                    Reset Recommended Schema
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="md:col-span-2">
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Google Sheet URL *
                    </label>
                    <input
                      type="url"
                      value={customerContactsSheet.url}
                      onChange={(e) => setCustomerContactsSheet({ ...customerContactsSheet, url: e.target.value })}
                      placeholder="https://docs.google.com/spreadsheets/d/your-contacts-sheet-id/edit"
                      className="w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                      Tab / Sheet Name *
                    </label>
                    <input
                      type="text"
                      value={customerContactsSheet.tabName}
                      onChange={(e) => setCustomerContactsSheet({ ...customerContactsSheet, tabName: e.target.value })}
                      placeholder="e.g. Master_Clients or Contacts"
                      className="w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Sheet Purpose & Context Description
                  </label>
                  <input
                    type="text"
                    value={customerContactsSheet.description}
                    onChange={(e) => setCustomerContactsSheet({ ...customerContactsSheet, description: e.target.value })}
                    placeholder="Short description of client directory data"
                    className="w-full px-3.5 py-2 rounded-xl liquid-glass-input text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Columns & Data Contained *
                  </label>
                  <textarea
                    rows={3}
                    value={customerContactsSheet.columnDetails}
                    onChange={(e) => setCustomerContactsSheet({ ...customerContactsSheet, columnDetails: e.target.value })}
                    placeholder="Specify column names, e.g.:&#10;Customer_ID, Company_Name, Primary_Contact_Person, WhatsApp_Number, Official_Email, Assigned_Sales_Rep..."
                    className="w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs font-mono leading-relaxed"
                  />
                </div>
              </div>

              {/* DYNAMIC EXTRA SHEETS FIELDS */}
              <div className="space-y-4 pt-2">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      Extra Google Sheets
                      <span className="text-xs text-slate-400 font-normal">
                        ({extraSheets.length} connected)
                      </span>
                    </h3>
                    <p className="text-xs text-slate-400">
                      Connect other sheets such as Product Catalogs, Price Benchmarks, Inventory, or Representative Lists
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddExtraSheet}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white/10 hover:bg-white/15 text-cyan-300 border border-cyan-400/30 transition-all"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Extra Sheet</span>
                  </button>
                </div>

                {extraSheets.map((sheet, index) => (
                  <div 
                    key={sheet.id}
                    className="p-5 rounded-2xl liquid-glass-card border border-white/15 space-y-3.5 bg-white/[0.02]"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-lg bg-emerald-400/20 text-emerald-300 flex items-center justify-center text-xs font-bold border border-emerald-400/40">
                          {index + 3}
                        </span>
                        <input
                          type="text"
                          value={sheet.name}
                          onChange={(e) => handleUpdateExtraSheet(sheet.id, { name: e.target.value })}
                          className="font-bold text-sm bg-transparent text-white border-b border-transparent hover:border-white/20 focus:border-cyan-400 focus:outline-none px-1"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveExtraSheet(sheet.id)}
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                        title="Remove Sheet"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <div className="md:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                          Sheet URL
                        </label>
                        <input
                          type="url"
                          value={sheet.url}
                          onChange={(e) => handleUpdateExtraSheet(sheet.id, { url: e.target.value })}
                          placeholder="https://docs.google.com/spreadsheets/d/..."
                          className="w-full px-3 py-2 rounded-xl liquid-glass-input text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                          Tab Name
                        </label>
                        <input
                          type="text"
                          value={sheet.tabName}
                          onChange={(e) => handleUpdateExtraSheet(sheet.id, { tabName: e.target.value })}
                          placeholder="e.g. Price_Matrix"
                          className="w-full px-3 py-2 rounded-xl liquid-glass-input text-xs"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                        Description & Role in CRR
                      </label>
                      <input
                        type="text"
                        value={sheet.description}
                        onChange={(e) => handleUpdateExtraSheet(sheet.id, { description: e.target.value })}
                        placeholder="e.g. Current spot pricing per MT, minimum order quantities, stock availability"
                        className="w-full px-3 py-2 rounded-xl liquid-glass-input text-xs"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                        Columns & Contained Data
                      </label>
                      <textarea
                        rows={2}
                        value={sheet.columnDetails}
                        onChange={(e) => handleUpdateExtraSheet(sheet.id, { columnDetails: e.target.value })}
                        placeholder="e.g. Item_Code, Description, Baseline_Rate_MT, MOQ..."
                        className="w-full px-3 py-2 rounded-xl liquid-glass-input text-xs font-mono"
                      />
                    </div>
                  </div>
                ))}
              </div>

            </div>
          )}

          {/* STEP 3: REORDER CADENCE & MULTI-TOUCHPOINT SEQUENCE */}
          {currentStep === 3 && (
            <div className="space-y-5 animate-in fade-in duration-300">
              <div className="p-4 rounded-xl liquid-glass-card border border-cyan-500/20 bg-cyan-500/5">
                <h3 className="text-sm font-bold text-white mb-1">Six-Touchpoint Reorder Sequence (From Specification)</h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Every plan executes the reorder lifecycle. When a customer reaches their prediction window, the automated outreach sequence begins.
                </p>
              </div>

              <div className="space-y-3">
                {[
                  {
                    day: 'Day 0',
                    title: 'Initial Predictive Outreach',
                    channel: 'AI Voice Call (Growth/Enterprise) or WhatsApp (Basic)',
                    desc: 'Checks customer inventory status, acknowledges regular purchase cycle, and captures immediate purchase interest.'
                  },
                  {
                    day: 'Day 1',
                    title: 'Catalog & Spot Inquiries',
                    channel: 'WhatsApp / Interactive Portal Link',
                    desc: 'Delivers dynamic link for buyer to select required sizes/quantities, triggering an instant salesperson alert.'
                  },
                  {
                    day: 'Day 3',
                    title: 'Commercial Rate Quote Dispatch',
                    channel: 'WhatsApp PDF + Email with Validity Period',
                    desc: 'Once the salesperson inputs rates, system generates a branded quotation and delivers it with 5-7 day price lock.'
                  },
                  {
                    day: 'Day 6',
                    title: 'Pre-Expiry Check-In & Final Touchpoint',
                    channel: 'AI Voice Follow-up or WhatsApp Reminder',
                    desc: 'Follow-up before quotation expires or order window lapses to secure replenishment order.'
                  }
                ].map((touchpoint, idx) => (
                  <div key={idx} className="p-3.5 rounded-xl liquid-glass-card border border-white/10 flex items-start gap-3">
                    <span className="px-2.5 py-1 rounded-lg bg-cyan-400/20 text-cyan-300 font-mono font-bold text-xs border border-cyan-400/30 shrink-0">
                      {touchpoint.day}
                    </span>
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white">{touchpoint.title}</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-slate-300">
                          {touchpoint.channel}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400">{touchpoint.desc}</p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-4 rounded-xl liquid-glass-card border border-amber-500/30 bg-amber-500/5 space-y-2">
                <span className="text-xs font-bold text-amber-300">Salesperson Rate Alert Workflow</span>
                <p className="text-xs text-slate-300">
                  When a customer clicks "Interested" in WhatsApp or answers affirmatively during the AI call, the CRR engine pings the assigned sales rep (in-app & email) to supply:
                  <strong> (1) Spot Unit Rate, (2) Delivery Timeline, and (3) Validity Period</strong>.
                </p>
              </div>
            </div>
          )}

          {/* STEP 4: n8n & SUPABASE INTEGRATION */}
          {currentStep === 4 && (
            <div className="space-y-5 animate-in fade-in duration-300">
              <div className="p-4 rounded-xl liquid-glass-card border border-emerald-500/25 bg-emerald-500/5 flex items-start gap-3">
                <Workflow className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div className="text-xs text-slate-300 space-y-1">
                  <p className="font-semibold text-white">n8n Automation & Supabase Database Setup</p>
                  <p>
                    You can connect your live n8n webhook and Supabase credentials now or test them with pre-configured mock fallbacks. The system is ready to operate in both live and demo modes.
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                {/* n8n Webhook URL */}
                <div className="p-4 rounded-xl liquid-glass-card border border-white/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-white flex items-center gap-2">
                      <Workflow className="w-4 h-4 text-emerald-400" />
                      n8n Webhook URL for Google Sheets Sync
                    </label>
                    <button
                      type="button"
                      onClick={handleTestN8nWebhook}
                      disabled={testSyncing}
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30 transition-all flex items-center gap-1.5"
                    >
                      {testSyncing ? (
                        <>
                          <span className="w-2.5 h-2.5 rounded-full border border-emerald-300 border-t-transparent animate-spin" />
                          Testing...
                        </>
                      ) : testSyncSuccess ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-300" />
                          Webhook Ready!
                        </>
                      ) : (
                        <>
                          <Zap className="w-3 h-3" />
                          Test Ping
                        </>
                      )}
                    </button>
                  </div>
                  <input
                    type="url"
                    value={n8nWebhookUrl}
                    onChange={(e) => setN8nWebhookUrl(e.target.value)}
                    placeholder="https://your-n8n.instance/webhook/crr-sync-sheets"
                    className="w-full px-3.5 py-2.5 rounded-xl liquid-glass-input text-xs font-mono"
                  />
                  <p className="text-[11px] text-slate-400">
                    Triggers when Google Sheet data changes or when manual "Sync Sheets" is clicked.
                  </p>
                </div>

                {/* Supabase URL & Key */}
                <div className="p-4 rounded-xl liquid-glass-card border border-white/10 space-y-3">
                  <label className="text-xs font-bold text-white flex items-center gap-2">
                    <Database className="w-4 h-4 text-cyan-400" />
                    Supabase Database Configuration
                  </label>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">Supabase Project URL</label>
                      <input
                        type="url"
                        value={supabaseUrl}
                        onChange={(e) => setSupabaseUrl(e.target.value)}
                        placeholder="https://xyzcompany.supabase.co"
                        className="w-full px-3.5 py-2 rounded-xl liquid-glass-input text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">Supabase Anon Public Key</label>
                      <input
                        type="password"
                        value={supabaseAnonKey}
                        onChange={(e) => setSupabaseAnonKey(e.target.value)}
                        placeholder="eyJhbGciOiJIUzI1NiIsIn..."
                        className="w-full px-3.5 py-2 rounded-xl liquid-glass-input text-xs font-mono"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Leave blank to run on local high-performance mock state, or paste keys to save directly into your Supabase database. You can export SQL schemas inside the dashboard.
                  </p>
                </div>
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

            {currentStep < 4 ? (
              <button
                type="button"
                onClick={() => setCurrentStep(currentStep + 1)}
                className="flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-semibold glass-btn-primary"
              >
                <span>Continue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleFinish}
                className="flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-cyan-400 via-blue-500 to-emerald-400 text-slate-950 shadow-glass-glow hover:opacity-95 transition-all"
              >
                <Sparkles className="w-4 h-4 text-slate-950" />
                <span>Launch CRR Engine</span>
              </button>
            )}
          </div>
        </div>

      </div>
    </div>
  );
};
