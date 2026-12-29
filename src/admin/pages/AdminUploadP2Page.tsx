import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ChevronDown,
  ChevronRight,
  Eye,
  FileUp,
  HelpCircle,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert
} from 'lucide-react';
import { adminApi } from '../lib/adminApi';
import { P2IndustryPack, P2IndustryPackArticle, P2IndustryPackUpload } from '../types';
import {
  AdminDetailDrawer,
  AdminPageHeader,
  StatusBadge,
  formatDateTime
} from '../components/AdminUI';

const AdminBadge: React.FC<{ label: string; tone?: 'cyan' | 'emerald' | 'amber' | 'rose' | 'purple' | 'slate' }> = ({
  label,
  tone
}) => <StatusBadge value={label} tone={tone} />;

const AdminCard: React.FC<{
  title?: string;
  subtitle?: string;
  right?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}> = ({ title, subtitle, right, className = '', children }) => (
  <div className={`liquid-glass rounded-2xl border border-white/15 p-5 ${className}`}>
    {(title || right) && (
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          {title && <h3 className="text-sm font-bold text-white">{title}</h3>}
          {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        {right}
      </div>
    )}
    {children}
  </div>
);

const AdminStatCard: React.FC<{
  label: string;
  value: string | number;
  accent?: 'cyan' | 'emerald' | 'amber' | 'purple' | 'blue';
}> = ({ label, value, accent = 'cyan' }) => {
  const accentMap: Record<string, string> = {
    cyan: 'text-cyan-300',
    emerald: 'text-emerald-300',
    amber: 'text-amber-300',
    purple: 'text-purple-300',
    blue: 'text-blue-300'
  };
  return (
    <div className="liquid-glass rounded-2xl border border-white/15 p-4">
      <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className={`text-xl font-extrabold mt-1 ${accentMap[accent] || 'text-white'}`}>{value}</p>
    </div>
  );
};

const AdminEmptyState: React.FC<{ title: string; description: string }> = ({ title, description }) => (
  <div className="py-8 text-center">
    <p className="text-sm font-semibold text-slate-200">{title}</p>
    <p className="text-xs text-slate-400 mt-1">{description}</p>
  </div>
);

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const NEW_INDUSTRY_VALUE = '__new__';

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

function getUploadStatusBadge(status: string) {
  const s = (status || '').toLowerCase();
  if (s === 'published') return <AdminBadge label="Published" tone="emerald" />;
  if (s === 'processing') return <AdminBadge label="Processing" tone="cyan" />;
  if (s === 'pending') return <AdminBadge label="Pending" tone="amber" />;
  if (s === 'failed') return <AdminBadge label="Failed" tone="rose" />;
  return <AdminBadge label={status || 'Unknown'} tone="slate" />;
}

function getArticleStatusBadge(status: string) {
  const s = (status || '').toLowerCase();
  if (s === 'published' || s === 'approved') return <AdminBadge label={status} tone="emerald" />;
  if (s === 'archived') return <AdminBadge label="Archived" tone="slate" />;
  return <AdminBadge label={status || 'Draft'} tone="amber" />;
}

export const AdminUploadP2Page: React.FC = () => {
  const [packs, setPacks] = useState<P2IndustryPack[]>([]);
  const [uploads, setUploads] = useState<P2IndustryPackUpload[]>([]);
  const [orgCountsByPackId, setOrgCountsByPackId] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Upload form state
  const [selectedIndustry, setSelectedIndustry] = useState<string>('');
  const [newIndustryName, setNewIndustryName] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [replaceAll, setReplaceAll] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  // Collapsible help
  const [helpOpen, setHelpOpen] = useState(false);

  // Upload history expandable rows
  const [expandedUploads, setExpandedUploads] = useState<Record<string, boolean>>({});

  // Pack details state
  const [articles, setArticles] = useState<P2IndustryPackArticle[]>([]);
  const [articlesLoading, setArticlesLoading] = useState(false);
  const [articleSearch, setArticleSearch] = useState('');
  const [viewingArticle, setViewingArticle] = useState<P2IndustryPackArticle | null>(null);
  const [updatingArticleId, setUpdatingArticleId] = useState<string | null>(null);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    const res = await adminApi.getP2Data();
    if (!res.ok) {
      setError(res.error);
      if (!silent) setLoading(false);
      return;
    }
    setPacks(res.packs);
    setUploads(res.uploads);
    setOrgCountsByPackId(res.orgCountsByPackId || {});
    setSelectedIndustry((prev) => {
      if (prev === NEW_INDUSTRY_VALUE) return prev;
      if (prev && res.packs.some((p) => p.id === prev)) return prev;
      return res.packs[0]?.id || NEW_INDUSTRY_VALUE;
    });
    if (!silent) setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Refresh every 10 seconds while anything is pending or processing
  const hasActiveUploads = useMemo(
    () => uploads.some((u) => u.status === 'pending' || u.status === 'processing'),
    [uploads]
  );

  useEffect(() => {
    if (!hasActiveUploads) return;
    const timer = setInterval(() => {
      loadData(true);
    }, 10000);
    return () => clearInterval(timer);
  }, [hasActiveUploads, loadData]);

  const selectedPack = useMemo(
    () => (selectedIndustry && selectedIndustry !== NEW_INDUSTRY_VALUE ? packs.find((p) => p.id === selectedIndustry) || null : null),
    [packs, selectedIndustry]
  );

  const loadArticles = useCallback(async (packId: string) => {
    setArticlesLoading(true);
    const res = await adminApi.getP2PackArticles(packId);
    if (res.ok) {
      setArticles(res.articles);
    } else {
      setArticles([]);
    }
    setArticlesLoading(false);
  }, []);

  useEffect(() => {
    if (selectedPack) {
      loadArticles(selectedPack.id);
    } else {
      setArticles([]);
    }
  }, [selectedPack, loadArticles]);

  const packHasActiveUpload = useMemo(() => {
    if (!selectedPack) return false;
    return uploads.some(
      (u) => u.pack_id === selectedPack.id && (u.status === 'pending' || u.status === 'processing')
    );
  }, [selectedPack, uploads]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(null);
    setSubmitError(null);
    setSubmitSuccess(null);
    const file = e.target.files?.[0] || null;
    if (!file) {
      setSelectedFile(null);
      return;
    }

    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith('.docx') || lowerName.endsWith('.doc')) {
      setSelectedFile(null);
      setFileError('Save as PDF first');
      return;
    }
    if (!lowerName.endsWith('.pdf') && !lowerName.endsWith('.txt') && !lowerName.endsWith('.md')) {
      setSelectedFile(null);
      setFileError('Only PDF, TXT, or MD files are supported.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setSelectedFile(null);
      setFileError('File exceeds the 10 MB maximum size.');
      return;
    }
    setSelectedFile(file);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    const isNew = selectedIndustry === NEW_INDUSTRY_VALUE;
    if (isNew && !newIndustryName.trim()) {
      setSubmitError('Please enter a name for the new industry.');
      return;
    }
    if (!isNew && !selectedIndustry) {
      setSubmitError('Please select an industry pack.');
      return;
    }
    if (!selectedFile) {
      setSubmitError('Please choose a PDF, TXT, or MD file to upload.');
      return;
    }
    if (!isNew && packHasActiveUpload) {
      setSubmitError('An upload is already pending or processing for this pack.');
      return;
    }
    if (!isNew && replaceAll) {
      const confirmed = window.confirm('All current items of this pack will be replaced.');
      if (!confirmed) return;
    }

    setSubmitting(true);
    try {
      const fileBase64 = await fileToBase64(selectedFile);
      const res = await adminApi.createP2Upload({
        packId: isNew ? undefined : selectedIndustry,
        newIndustryName: isNew ? newIndustryName.trim() : undefined,
        mode: !isNew && replaceAll ? 'replace' : 'add',
        fileName: selectedFile.name,
        contentType: selectedFile.type || 'application/octet-stream',
        fileBase64
      });

      if (!res.ok) {
        setSubmitError(res.error);
        setSubmitting(false);
        return;
      }

      setSubmitSuccess(`Uploaded "${selectedFile.name}" for ${res.pack.name}. Status: Pending.`);
      setSelectedFile(null);
      setNewIndustryName('');
      setReplaceAll(false);
      setSelectedIndustry(res.pack.id);
      await loadData(true);
    } catch (err: any) {
      setSubmitError(err?.message || 'Upload failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleArticleStatus = async (article: P2IndustryPackArticle) => {
    const isArchived = (article.status || '').toLowerCase() === 'archived';
    const nextStatus = isArchived ? 'published' : 'archived';
    setUpdatingArticleId(article.id);
    const res = await adminApi.updateP2ArticleStatus(article.id, nextStatus);
    if (res.ok) {
      setArticles((prev) => prev.map((a) => (a.id === article.id ? res.article : a)));
      if (viewingArticle?.id === article.id) {
        setViewingArticle(res.article);
      }
    }
    setUpdatingArticleId(null);
  };

  const packById = useMemo(() => {
    const map = new Map<string, P2IndustryPack>();
    packs.forEach((p) => map.set(p.id, p));
    return map;
  }, [packs]);

  const packStats = useMemo(() => {
    const publishedItems = articles.filter((a) => a.status !== 'archived').length;
    const approvedAnswers = articles.filter(
      (a) =>
        a.status !== 'archived' &&
        ['faq', 'answer', 'answers', 'q&a', 'qa'].includes((a.category || '').toLowerCase())
    ).length;
    const troubleshootingGuides = articles.filter(
      (a) =>
        a.status !== 'archived' &&
        ['troubleshooting', 'guide', 'troubleshooting_guide'].includes((a.category || '').toLowerCase())
    ).length;
    const safetyRulesCount = Array.isArray(selectedPack?.safety_rules) ? selectedPack!.safety_rules!.length : 0;
    const orgCount = selectedPack ? orgCountsByPackId[selectedPack.id] || 0 : 0;
    return {
      publishedItems,
      approvedAnswers,
      troubleshootingGuides,
      safetyRulesCount,
      orgCount
    };
  }, [articles, selectedPack, orgCountsByPackId]);

  const filteredArticles = useMemo(() => {
    const q = articleSearch.trim().toLowerCase();
    if (!q) return articles;
    return articles.filter(
      (a) =>
        (a.title || '').toLowerCase().includes(q) ||
        (a.category || '').toLowerCase().includes(q) ||
        (a.status || '').toLowerCase().includes(q) ||
        (a.content || '').toLowerCase().includes(q)
    );
  }, [articles, articleSearch]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-400">
        <Loader2 className="w-6 h-6 animate-spin mr-2 text-cyan-400" />
        Loading P2 industry packs...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Upload for P2"
        subtitle="Manage industry packs, upload source documents, and inspect published answers and safety rules."
        actions={
          <button
            onClick={() => loadData()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-semibold text-slate-200 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${hasActiveUploads ? 'animate-spin text-cyan-400' : ''}`} />
            Refresh
          </button>
        }
      />

      {/* 1. Short explanation at the top */}
      <AdminCard>
        <p className="text-sm text-slate-200 leading-relaxed">
          Upload an industry document. Answers and troubleshooting steps are published directly to every organisation
          that selects the pack. The pack is used only when the organisation&apos;s Knowledge Base and website have no
          answer, including its safety rules. Check the published list after each upload.
        </p>
      </AdminCard>

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* 2. Upload card & 3. Collapsible help */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <AdminCard className="lg:col-span-2" title="Upload Industry Document">
          <form onSubmit={handleUploadSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                  Industry
                </label>
                <select
                  value={selectedIndustry}
                  onChange={(e) => {
                    setSelectedIndustry(e.target.value);
                    setReplaceAll(false);
                    setSubmitError(null);
                    setSubmitSuccess(null);
                  }}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#0d121f] border border-white/15 text-sm text-white focus:outline-none focus:border-cyan-400/60"
                >
                  {packs.map((pack) => (
                    <option key={pack.id} value={pack.id}>
                      {pack.name} ({pack.industry_key})
                    </option>
                  ))}
                  <option value={NEW_INDUSTRY_VALUE}>+ New industry</option>
                </select>
              </div>

              {selectedIndustry === NEW_INDUSTRY_VALUE && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    New Industry Name
                  </label>
                  <input
                    type="text"
                    value={newIndustryName}
                    onChange={(e) => setNewIndustryName(e.target.value)}
                    placeholder="e.g. Solar & Inverters"
                    className="w-full px-3 py-2.5 rounded-xl bg-[#0d121f] border border-white/15 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400/60"
                  />
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Document (PDF, TXT, or MD Î“Ã‡Ã¶ max 10 MB)
              </label>
              <input
                type="file"
                accept=".pdf,.txt,.md,.docx,.doc"
                onChange={handleFileChange}
                className="block w-full text-sm text-slate-300 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-cyan-500/20 file:text-cyan-200 hover:file:bg-cyan-500/30 cursor-pointer"
              />
              {fileError && <p className="mt-1.5 text-xs font-semibold text-rose-300">{fileError}</p>}
            </div>

            {selectedIndustry !== NEW_INDUSTRY_VALUE && (
              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={replaceAll}
                  onChange={(e) => setReplaceAll(e.target.checked)}
                  className="w-4 h-4 rounded border-white/20 bg-[#0d121f] text-cyan-500 focus:ring-cyan-500/40"
                />
                <span className="text-sm text-slate-200">Replace all content</span>
              </label>
            )}

            {packHasActiveUpload && (
              <div className="rounded-xl bg-amber-500/15 border border-amber-500/30 px-3.5 py-2.5 text-xs text-amber-200">
                An upload is currently pending or processing for this pack. A second upload is blocked until it
                finishes.
              </div>
            )}

            {submitError && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-200">
                {submitError}
              </div>
            )}

            {submitSuccess && (
              <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-3.5 py-2.5 text-xs text-emerald-200">
                {submitSuccess}
              </div>
            )}

            <div className="pt-1">
              <button
                type="submit"
                disabled={submitting || packHasActiveUpload || !!fileError}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-bold text-white shadow-glass-glow transition-all"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
                {submitting ? 'Uploading...' : 'Upload Document'}
              </button>
            </div>
          </form>
        </AdminCard>

        {/* 3. What to include in the document (collapsible help) */}
        <AdminCard>
          <button
            type="button"
            onClick={() => setHelpOpen((prev) => !prev)}
            className="w-full flex items-center justify-between text-left"
          >
            <span className="inline-flex items-center gap-2 text-sm font-bold text-white">
              <HelpCircle className="w-4 h-4 text-cyan-400" />
              What to include in the document
            </span>
            {helpOpen ? (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronRight className="w-4 h-4 text-slate-400" />
            )}
          </button>

          {helpOpen && (
            <div className="mt-4 space-y-2.5 text-xs text-slate-300 leading-relaxed border-t border-white/10 pt-3">
              <ul className="list-disc pl-4 space-y-1.5">
                <li>Questions with answers</li>
                <li>Troubleshooting steps per problem</li>
                <li>Safety emergencies with what to tell the customer</li>
                <li>Example customer messages</li>
                <li>Rules for the AI</li>
              </ul>
              <p className="text-amber-300/90 pt-1">
                Note: Test sets, sources, internal notes, and blank templates are not published.
              </p>
            </div>
          )}
        </AdminCard>
      </div>

      {/* 4. Upload history */}
      <AdminCard
        title="Upload History"
        subtitle={hasActiveUploads ? 'Auto-refreshing every 10 seconds while uploads are active' : undefined}
      >
        {uploads.length === 0 ? (
          <AdminEmptyState title="No uploads yet" description="Upload an industry document above to get started." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-slate-400">
                  <th className="py-2.5 px-3">File Name</th>
                  <th className="py-2.5 px-3">Industry</th>
                  <th className="py-2.5 px-3">Mode</th>
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-sm">
                {uploads.map((u) => {
                  const packName = packById.get(u.pack_id)?.name || u.pack_id;
                  const isExpanded = !!expandedUploads[u.id];
                  const hasResult = u.status === 'published' && u.result;
                  return (
                    <React.Fragment key={u.id}>
                      <tr className="hover:bg-white/[0.02]">
                        <td className="py-3 px-3 font-medium text-white">{u.file_name}</td>
                        <td className="py-3 px-3 text-slate-300">{packName}</td>
                        <td className="py-3 px-3">
                          <AdminBadge label={u.mode} tone={u.mode === 'replace' ? 'amber' : 'slate'} />
                        </td>
                        <td className="py-3 px-3 text-slate-400 text-xs">{formatDateTime(u.created_at)}</td>
                        <td className="py-3 px-3">{getUploadStatusBadge(u.status)}</td>
                        <td className="py-3 px-3 text-xs">
                          {u.status === 'failed' && u.error && (
                            <span className="text-rose-300">{u.error}</span>
                          )}
                          {hasResult && (
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedUploads((prev) => ({ ...prev, [u.id]: !prev[u.id] }))
                              }
                              className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 font-semibold"
                            >
                              {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                              View summary
                            </button>
                          )}
                        </td>
                      </tr>
                      {isExpanded && hasResult && (
                        <tr className="bg-white/[0.02]">
                          <td colSpan={6} className="px-4 py-3 text-xs text-slate-300 space-y-2">
                            <div className="flex flex-wrap gap-4">
                              <span>
                                <strong className="text-white">Published items:</strong>{' '}
                                {Array.isArray(u.result?.published_items) ? u.result!.published_items.length : 0}
                              </span>
                              <span>
                                <strong className="text-white">Safety rules:</strong>{' '}
                                {u.result?.safety_rules_count ?? 0}
                              </span>
                              <span>
                                <strong className="text-white">Skipped sections:</strong>{' '}
                                {Array.isArray(u.result?.skipped_sections) ? u.result!.skipped_sections.length : 0}
                              </span>
                            </div>
                            {Array.isArray(u.result?.published_items) && u.result!.published_items.length > 0 && (
                              <div>
                                <p className="font-semibold text-slate-200 mb-1">Published items:</p>
                                <ul className="list-disc pl-5 space-y-0.5 text-slate-300">
                                  {u.result!.published_items.map((item: any, idx: number) => (
                                    <li key={idx}>{typeof item === 'string' ? item : item?.title || JSON.stringify(item)}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {Array.isArray(u.result?.skipped_sections) && u.result!.skipped_sections.length > 0 && (
                              <div>
                                <p className="font-semibold text-amber-200 mb-1">Skipped sections:</p>
                                <ul className="list-disc pl-5 space-y-0.5 text-amber-200/80">
                                  {u.result!.skipped_sections.map((sec: any, idx: number) => (
                                    <li key={idx}>{typeof sec === 'string' ? sec : sec?.title || JSON.stringify(sec)}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </AdminCard>

      {/* 5. Pack details (for the selected pack) */}
      {selectedPack && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">Pack Details: {selectedPack.name}</h2>
            <AdminBadge label={selectedPack.status} tone={selectedPack.status === 'published' ? 'emerald' : 'amber'} />
          </div>

          {packStats.safetyRulesCount === 0 && (
            <div className="rounded-xl bg-amber-500/15 border border-amber-500/30 px-4 py-3 flex items-center gap-3 text-sm text-amber-200">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
              <span>Warning: This pack currently has no safety rules configured.</span>
            </div>
          )}

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            <AdminStatCard label="Published Items" value={packStats.publishedItems} accent="cyan" />
            <AdminStatCard label="Approved Answers" value={packStats.approvedAnswers} accent="emerald" />
            <AdminStatCard label="Troubleshooting" value={packStats.troubleshootingGuides} accent="purple" />
            <AdminStatCard label="Safety Rules" value={packStats.safetyRulesCount} accent="amber" />
            <AdminStatCard label="Organisations" value={packStats.orgCount} accent="blue" />
            <AdminStatCard
              label="Last Updated"
              value={selectedPack.updated_at ? new Date(selectedPack.updated_at).toLocaleDateString() : 'Î“Ã‡Ã¶'}
              accent="cyan"
            />
          </div>

          {/* Searchable items table */}
          <AdminCard
            title="Published Items"
            right={
              <div className="relative w-64">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={articleSearch}
                  onChange={(e) => setArticleSearch(e.target.value)}
                  placeholder="Search items..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[#0d121f] border border-white/15 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-400/60"
                />
              </div>
            }
          >
            {articlesLoading ? (
              <div className="py-8 flex items-center justify-center text-slate-400 text-sm">
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
                Loading items...
              </div>
            ) : filteredArticles.length === 0 ? (
              <AdminEmptyState title="No items found" description="No articles match your search or this pack has no items yet." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/10 text-xs uppercase tracking-wider text-slate-400">
                      <th className="py-2.5 px-3">Title</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Updated</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 text-sm">
                    {filteredArticles.map((article) => {
                      const isArchived = (article.status || '').toLowerCase() === 'archived';
                      return (
                        <tr key={article.id} className="hover:bg-white/[0.02]">
                          <td className="py-3 px-3 font-medium text-white">{article.title}</td>
                          <td className="py-3 px-3 text-slate-300">{article.category || 'Î“Ã‡Ã¶'}</td>
                          <td className="py-3 px-3">{getArticleStatusBadge(article.status)}</td>
                          <td className="py-3 px-3 text-xs text-slate-400">{formatDateTime(article.updated_at)}</td>
                          <td className="py-3 px-3 text-right space-x-2">
                            <button
                              type="button"
                              onClick={() => setViewingArticle(article)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-xs text-slate-200"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              View
                            </button>
                            <button
                              type="button"
                              disabled={updatingArticleId === article.id}
                              onClick={() => handleToggleArticleStatus(article)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-50 text-xs text-slate-200"
                            >
                              {isArchived ? (
                                <>
                                  <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
                                  Restore
                                </>
                              ) : (
                                <>
                                  <Archive className="w-3.5 h-3.5 text-amber-400" />
                                  Archive
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </AdminCard>

          {/* Read-only safety rules & AI rules */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <AdminCard title="Safety Rules (Read-Only)">
              {!Array.isArray(selectedPack.safety_rules) || selectedPack.safety_rules.length === 0 ? (
                <p className="text-xs text-slate-400">No safety rules defined for this pack.</p>
              ) : (
                <div className="space-y-3">
                  {selectedPack.safety_rules.map((rule, idx) => (
                    <div key={idx} className="rounded-xl bg-white/[0.03] border border-white/10 p-3 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-white inline-flex items-center gap-1.5">
                          <ShieldAlert className="w-4 h-4 text-amber-400" />
                          {rule.label || `Rule ${idx + 1}`}
                        </span>
                        {rule.level && <AdminBadge label={rule.level} tone="rose" />}
                      </div>
                      {Array.isArray(rule.keywords) && rule.keywords.length > 0 && (
                        <p className="text-xs text-slate-400">
                          <strong className="text-slate-300">Keywords:</strong> {rule.keywords.join(', ')}
                        </p>
                      )}
                      {(rule.message_to_customer || rule.message) && (
                        <p className="text-xs text-slate-200">
                          <strong className="text-slate-300">Message to customer:</strong>{' '}
                          {rule.message_to_customer || rule.message}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </AdminCard>

            <AdminCard title="AI Rules (Read-Only)">
              {selectedPack.ai_rules ? (
                <pre className="whitespace-pre-wrap text-xs text-slate-200 font-sans leading-relaxed bg-white/[0.03] border border-white/10 rounded-xl p-3">
                  {selectedPack.ai_rules}
                </pre>
              ) : (
                <p className="text-xs text-slate-400">No AI rules defined for this pack.</p>
              )}
            </AdminCard>
          </div>
        </div>
      )}

      {/* Article full content drawer */}
      {viewingArticle && (
        <AdminDetailDrawer
          isOpen={!!viewingArticle}
          onClose={() => setViewingArticle(null)}
          title={viewingArticle.title || 'Article'}
          subtitle={`${viewingArticle.category || 'Uncategorized'} Î“Ã‡Ã³ ${viewingArticle.status}`}
        >
          <div className="space-y-4">
            <pre className="whitespace-pre-wrap text-sm text-slate-200 font-sans leading-relaxed bg-[#0d121f] border border-white/10 rounded-xl p-4">
              {viewingArticle.content}
            </pre>
          </div>
        </AdminDetailDrawer>
      )}
    </div>
  );
};
