import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  Plus,
  RefreshCw,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  BookOpen,
  X,
  Save,
  CheckCircle2,
  Archive,
  Edit3,
  Upload,
  FileText,
  Download,
} from 'lucide-react';
import {
  CcKbArticle,
  CcKbCategory,
  CcKbDraftReply,
  CcKbFilters,
  CcKbGap,
  KbArticleStatus,
  KbArticleType,
  KbDraftReplyStatus,
} from '../../types/customerCare';
import {
  createKbArticle,
  fetchKbArticles,
  fetchKbCategories,
  fetchKbDraftReplies,
  fetchKbGaps,
  getKbDocumentSignedUrl,
  saveKbCategory,
  updateKbArticle,
  updateKbArticleStatus,
  updateKbDraftReplyStatus,
  updateKbGapStatus,
  uploadKbDocument,
} from '../../lib/customerCareApi';

type KbSubTab = 'articles' | 'faqs' | 'drafts' | 'gaps';

const ARTICLE_TYPES: { value: KbArticleType; label: string }[] = [
  { value: 'article', label: 'Article' },
  { value: 'faq', label: 'FAQ' },
  { value: 'policy', label: 'Policy' },
  { value: 'product', label: 'Product' },
  { value: 'service', label: 'Service' },
  { value: 'company_info', label: 'Company Info' },
  { value: 'troubleshooting', label: 'Troubleshooting' },
];

function isStale90Days(lastReviewedAt?: string | null): boolean {
  if (!lastReviewedAt) return false;
  const diffMs = Date.now() - new Date(lastReviewedAt).getTime();
  return diffMs > 90 * 24 * 60 * 60 * 1000;
}

const MAX_DOC_BYTES = 10 * 1024 * 1024;
const ALLOWED_DOC_EXTS = new Set(['pdf', 'docx', 'txt']);

function getExtractionBadge(status?: string | null): { label: string; tone: string } {
  const s = (status || 'pending').toLowerCase();
  if (s === 'completed') {
    return { label: 'Completed', tone: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' };
  }
  if (s === 'processing') {
    return { label: 'Processing', tone: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30' };
  }
  if (s === 'failed') {
    return { label: 'Failed', tone: 'bg-rose-500/20 text-rose-300 border-rose-500/30' };
  }
  return { label: 'Pending', tone: 'bg-amber-500/20 text-amber-300 border-amber-500/30' };
}

interface P2KnowledgeBaseViewProps {
  organisationId: string;
}

export const P2KnowledgeBaseView: React.FC<P2KnowledgeBaseViewProps> = ({
  organisationId,
}) => {
  const [subTab, setSubTab] = useState<KbSubTab>('articles');

  const [filters, setFilters] = useState<CcKbFilters>({
    search: '',
    category: 'all',
    status: 'all',
    articleType: 'all',
    sortBy: 'updated_at',
    sortDir: 'desc',
    page: 1,
    pageSize: 12,
  });

  const [articles, setArticles] = useState<CcKbArticle[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [kbCategories, setKbCategories] = useState<CcKbCategory[]>([]);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  // Draft Replies state
  const [drafts, setDrafts] = useState<CcKbDraftReply[]>([]);
  const [draftsStatusFilter, setDraftsStatusFilter] = useState<string>('pending_review');
  const [draftsLoading, setDraftsLoading] = useState(false);
  const [draftAnswers, setDraftAnswers] = useState<Record<string, string>>({});
  const [draftNotes, setDraftNotes] = useState<Record<string, string>>({});
  const [sendingDraftId, setSendingDraftId] = useState<string | null>(null);
  const [draftSuccess, setDraftSuccess] = useState<string | null>(null);

  // Gaps state
  const [gaps, setGaps] = useState<CcKbGap[]>([]);
  const [gapsLoading, setGapsLoading] = useState(false);
  const [creatingFromGapId, setCreatingFromGapId] = useState<string | null>(null);

  const [selectedArticle, setSelectedArticle] = useState<CcKbArticle | null>(null);
  const [editingArticle, setEditingArticle] = useState<CcKbArticle | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  // Form state
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [keywordsInput, setKeywordsInput] = useState('');
  const [articleType, setArticleType] = useState<KbArticleType>('article');
  const [question, setQuestion] = useState('');
  const [shortAnswer, setShortAnswer] = useState('');
  const [lastReviewedAt, setLastReviewedAt] = useState<string | null>(null);
  const [status, setStatus] = useState<KbArticleStatus>('draft');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Upload Document state
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [downloadingDoc, setDownloadingDoc] = useState(false);

  const loadArticles = useCallback(async () => {
    if (!organisationId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const effectiveFilters: CcKbFilters = {
        ...filters,
        articleType: subTab === 'faqs' ? 'faq' : filters.articleType || 'all',
      };
      const res = await fetchKbArticles(organisationId, effectiveFilters);
      setArticles(res.articles);
      setTotalCount(res.totalCount);
    } catch (err: any) {
      setError(err?.message || 'Failed to load knowledge base articles.');
    } finally {
      setLoading(false);
    }
  }, [organisationId, filters, subTab]);

  const loadCategories = useCallback(async () => {
    if (!organisationId) return;
    try {
      const list = await fetchKbCategories(organisationId);
      setKbCategories(list);
    } catch {
      // non-fatal
    }
  }, [organisationId]);

  const loadDrafts = useCallback(async () => {
    if (!organisationId) return;
    setDraftsLoading(true);
    setError(null);
    try {
      const list = await fetchKbDraftReplies(organisationId, draftsStatusFilter);
      setDrafts(list);
      const ansMap: Record<string, string> = {};
      list.forEach((d) => {
        ansMap[d.id] = d.draft_answer;
      });
      setDraftAnswers(ansMap);
    } catch (err: any) {
      setError(err?.message || 'Failed to load draft replies.');
    } finally {
      setDraftsLoading(false);
    }
  }, [organisationId, draftsStatusFilter]);

  const loadGaps = useCallback(async () => {
    if (!organisationId) return;
    setGapsLoading(true);
    setError(null);
    try {
      const list = await fetchKbGaps(organisationId, 'open');
      setGaps(list);
    } catch (err: any) {
      setError(err?.message || 'Failed to load knowledge base gaps.');
    } finally {
      setGapsLoading(false);
    }
  }, [organisationId]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    if (subTab === 'articles' || subTab === 'faqs') {
      loadArticles();
    } else if (subTab === 'drafts') {
      loadDrafts();
    } else if (subTab === 'gaps') {
      loadGaps();
    }
  }, [subTab, loadArticles, loadDrafts, loadGaps]);

  const categories = Array.from(
    new Set([
      ...kbCategories.map((c) => c.name),
      ...articles.map((a) => a.category).filter(Boolean) as string[],
    ])
  );

  const openCreate = (prefillQuestion?: string, gapId?: string) => {
    setEditingArticle(null);
    setCreatingFromGapId(gapId || null);
    setTitle(prefillQuestion || '');
    setContent('');
    setCategory('');
    setTagsInput('');
    setKeywordsInput('');
    setArticleType(subTab === 'faqs' ? 'faq' : 'article');
    setQuestion(prefillQuestion || '');
    setShortAnswer('');
    setLastReviewedAt(null);
    setStatus('draft');
    setAddingCategory(false);
    setNewCategoryName('');
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEdit = (article: CcKbArticle) => {
    setEditingArticle(article);
    setCreatingFromGapId(null);
    setTitle(article.title);
    setContent(article.content);
    setCategory(article.category || '');
    setTagsInput(Array.isArray(article.tags) ? article.tags.join(', ') : '');
    setKeywordsInput(Array.isArray(article.keywords) ? article.keywords.join(', ') : '');
    setArticleType((article.article_type as KbArticleType) || 'article');
    setQuestion(article.question || '');
    setShortAnswer(article.short_answer || '');
    setLastReviewedAt(article.last_reviewed_at || null);
    setStatus(article.status);
    setAddingCategory(false);
    setNewCategoryName('');
    setFormError(null);
    setIsFormOpen(true);
  };

  const handleSelectUploadFile = (file: File | null) => {
    setUploadError(null);
    if (!file) {
      setUploadFile(null);
      return;
    }
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!ALLOWED_DOC_EXTS.has(ext)) {
      setUploadFile(null);
      setUploadError('Unsupported file type. Please select a PDF, DOCX, or TXT file.');
      return;
    }
    if (file.size > MAX_DOC_BYTES) {
      setUploadFile(null);
      setUploadError('File size exceeds the 10 MB maximum.');
      return;
    }
    setUploadFile(file);
  };

  const handleUploadDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      setUploadError('Please select a document to upload.');
      return;
    }
    setUploading(true);
    setUploadError(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const res = String(reader.result || '');
          const idx = res.indexOf(',');
          resolve(idx >= 0 ? res.slice(idx + 1) : res);
        };
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsDataURL(uploadFile);
      });
      const created = await uploadKbDocument(
        organisationId,
        uploadFile.name,
        uploadFile.type || 'application/octet-stream',
        base64
      );
      setIsUploadOpen(false);
      setUploadFile(null);
      setSelectedArticle(created);
      loadArticles();
    } catch (err: any) {
      setUploadError(err?.message || 'Failed to upload document.');
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadDocument = async (article: CcKbArticle) => {
    setDownloadingDoc(true);
    try {
      const { signedUrl } = await getKbDocumentSignedUrl(organisationId, article.id);
      window.open(signedUrl, '_blank', 'noopener,noreferrer');
    } catch (err: any) {
      setError(err?.message || 'Failed to download document.');
    } finally {
      setDownloadingDoc(false);
    }
  };

  const handleAddCategory = async () => {
    if (!newCategoryName.trim()) return;
    try {
      const created = await saveKbCategory({
        organisationId,
        name: newCategoryName.trim(),
      });
      await loadCategories();
      setCategory(created.name);
      setNewCategoryName('');
      setAddingCategory(false);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to add category.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!title.trim()) {
      setFormError('Article title is required.');
      return;
    }
    if (!content.trim()) {
      setFormError('Article content is required.');
      return;
    }

    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const keywords = keywordsInput
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      if (editingArticle) {
        const updated = await updateKbArticle(
          organisationId,
          editingArticle.id,
          {
            organisationId,
            title,
            content,
            category: category || null,
            tags,
            status,
            article_type: articleType,
            question: articleType === 'faq' ? question || null : null,
            short_answer: articleType === 'faq' ? shortAnswer || null : null,
            keywords,
            last_reviewed_at: lastReviewedAt,
          },
          editingArticle.version
        );
        if (selectedArticle?.id === updated.id) setSelectedArticle(updated);
      } else {
        await createKbArticle({
          organisationId,
          title,
          content,
          category: category || null,
          tags,
          status,
          article_type: articleType,
          question: articleType === 'faq' ? question || null : null,
          short_answer: articleType === 'faq' ? shortAnswer || null : null,
          keywords,
          last_reviewed_at: lastReviewedAt,
        });
        if (creatingFromGapId) {
          await updateKbGapStatus(organisationId, creatingFromGapId, 'article_created');
          setCreatingFromGapId(null);
          if (subTab === 'gaps') loadGaps();
        }
      }
      setIsFormOpen(false);
      loadArticles();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save article.');
    } finally {
      setSaving(false);
    }
  };

  const handleDraftAction = async (
    draft: CcKbDraftReply,
    nextStatus: KbDraftReplyStatus
  ) => {
    if (sendingDraftId === draft.id) return;
    setSendingDraftId(draft.id);
    setError(null);
    setDraftSuccess(null);
    try {
      await updateKbDraftReplyStatus(
        organisationId,
        draft.id,
        nextStatus,
        draftNotes[draft.id] || null,
        draftAnswers[draft.id]
      );
      if (nextStatus === 'approved') {
        setDraftSuccess('Reply approved and sent successfully.');
      } else {
        setDraftSuccess('Draft reply rejected.');
      }
      loadDrafts();
    } catch (err: any) {
      setError(err?.message || 'Failed to update draft reply.');
      loadDrafts();
    } finally {
      setSendingDraftId(null);
    }
  };

  const handleIgnoreGap = async (gapId: string) => {
    setError(null);
    try {
      await updateKbGapStatus(organisationId, gapId, 'ignored');
      loadGaps();
    } catch (err: any) {
      setError(err?.message || 'Failed to ignore gap.');
    }
  };

  const handleStatusChange = async (article: CcKbArticle, nextStatus: KbArticleStatus) => {
    setError(null);
    try {
      const updated = await updateKbArticleStatus(organisationId, article.id, nextStatus);
      if (selectedArticle?.id === updated.id) setSelectedArticle(updated);
      loadArticles();
    } catch (err: any) {
      setError(err?.message || 'Failed to update article status.');
    }
  };

  const toggleSort = (col: CcKbFilters['sortBy']) => {
    setFilters((prev) => ({
      ...prev,
      sortBy: col,
      sortDir: prev.sortBy === col && prev.sortDir === 'desc' ? 'asc' : 'desc',
      page: 1,
    }));
  };

  const totalPages = Math.max(1, Math.ceil(totalCount / filters.pageSize));

  if (!organisationId) {
    return (
      <div className="liquid-glass-card rounded-2xl p-8 border border-white/15 text-center text-slate-300">
        Select or create an organization to manage Knowledge Base articles.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Knowledge Base</h1>
          <p className="text-sm text-slate-400 mt-1">
            {subTab === 'drafts'
              ? `${drafts.length} draft repl${drafts.length === 1 ? 'y' : 'ies'}`
              : subTab === 'gaps'
              ? `${gaps.length} gap${gaps.length === 1 ? '' : 's'}`
              : subTab === 'faqs'
              ? `${totalCount} FAQ${totalCount === 1 ? '' : 's'}`
              : `${totalCount} article${totalCount === 1 ? '' : 's'}`}
            {' · Only published articles are exposed to backend integrations'}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={() => {
              if (subTab === 'drafts') loadDrafts();
              else if (subTab === 'gaps') loadGaps();
              else loadArticles();
            }}
            className="px-3.5 py-2 rounded-xl liquid-glass border border-white/15 text-slate-200 hover:text-white hover:bg-white/10 text-sm font-medium flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
          <button
            onClick={() => openCreate()}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-sm font-semibold flex items-center gap-2 shadow-glass-glow"
          >
            <Plus className="w-4 h-4" />
            {subTab === 'faqs' ? 'New FAQ' : 'Write Article'}
          </button>
          <button
            onClick={() => {
              setUploadFile(null);
              setUploadError(null);
              setIsUploadOpen(true);
            }}
            className="px-4 py-2 rounded-xl liquid-glass border border-white/15 text-slate-200 hover:text-white hover:bg-white/10 text-sm font-medium flex items-center gap-2"
          >
            <Upload className="w-4 h-4 text-cyan-400" />
            Upload Document
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-white/10 pb-3">
        {(
          [
            { id: 'articles', label: 'Articles' },
            { id: 'faqs', label: 'FAQs' },
            { id: 'drafts', label: 'Draft Replies' },
            { id: 'gaps', label: 'Gaps' },
          ] as { id: KbSubTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            onClick={() => {
              setSubTab(tab.id);
              setFilters((prev) => ({ ...prev, page: 1 }));
            }}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
              subTab === tab.id
                ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                : 'bg-white/5 text-slate-300 hover:bg-white/10 border border-transparent'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {subTab === 'drafts' && (
        <div className="space-y-4">
          {draftSuccess && (
            <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-4 py-3 text-sm text-emerald-200 flex items-center justify-between gap-3">
              <span>{draftSuccess}</span>
              <button
                type="button"
                onClick={() => setDraftSuccess(null)}
                className="text-xs text-emerald-300 hover:text-white"
              >
                Dismiss
              </button>
            </div>
          )}
          <div className="liquid-glass-card rounded-2xl p-4 border border-white/15 flex items-center justify-between gap-3">
            <span className="text-sm text-slate-300 font-medium">Filter by status</span>
            <select
              value={draftsStatusFilter}
              onChange={(e) => setDraftsStatusFilter(e.target.value)}
              className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
            >
              <option value="pending_review">Pending Review</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="sent">Sent</option>
              <option value="failed">Failed</option>
              <option value="all">All</option>
            </select>
          </div>

          {draftsLoading ? (
            <div className="liquid-glass-card rounded-2xl p-10 border border-white/15 flex items-center justify-center gap-3 text-slate-300">
              <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" />
              <span>Loading draft replies...</span>
            </div>
          ) : drafts.length === 0 ? (
            <div className="liquid-glass-card rounded-2xl p-10 border border-white/15 text-center text-slate-400 text-sm">
              No draft replies found.
            </div>
          ) : (
            <div className="space-y-4">
              {drafts.map((draft) => {
                const linkedTitles = (draft.article_ids || [])
                  .map((id) => articles.find((a) => a.id === id)?.title || id)
                  .filter(Boolean);
                return (
                  <div
                    key={draft.id}
                    className="liquid-glass-card rounded-2xl p-5 border border-white/15 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {draft.channel && (
                          <span className="px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-xs uppercase">
                            {draft.channel}
                          </span>
                        )}
                        <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-slate-300 text-xs capitalize">
                          {draft.status.replace('_', ' ')}
                        </span>
                      </div>
                      <span className="text-xs text-slate-400">
                        {new Date(draft.created_at).toLocaleString()}
                      </span>
                    </div>

                    <div>
                      <p className="text-xs uppercase text-slate-400 font-semibold mb-1">
                        Customer Question
                      </p>
                      <p className="text-sm text-white">{draft.customer_question}</p>
                    </div>

                    {linkedTitles.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs text-slate-400">Linked articles:</span>
                        {linkedTitles.map((t, idx) => (
                          <span
                            key={idx}
                            className="px-2 py-0.5 rounded-md bg-white/10 text-slate-300 text-xs"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    )}

                    <div>
                      <label className="block text-xs uppercase text-slate-400 font-semibold mb-1">
                        Draft Answer
                      </label>
                      <textarea
                        rows={4}
                        value={draftAnswers[draft.id] ?? draft.draft_answer}
                        onChange={(e) =>
                          setDraftAnswers((prev) => ({ ...prev, [draft.id]: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                      />
                    </div>

                    {draft.status === 'pending_review' && (
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                        <input
                          type="text"
                          value={draftNotes[draft.id] || ''}
                          onChange={(e) =>
                            setDraftNotes((prev) => ({ ...prev, [draft.id]: e.target.value }))
                          }
                          placeholder="Optional review note..."
                          className="flex-1 min-w-[200px] px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            disabled={sendingDraftId === draft.id}
                            onClick={() => handleDraftAction(draft, 'rejected')}
                            className="px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-rose-200 text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            Reject
                          </button>
                          <button
                            disabled={sendingDraftId === draft.id}
                            onClick={() => handleDraftAction(draft, 'approved')}
                            className="px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-200 text-xs font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            {sendingDraftId === draft.id ? 'Sending...' : 'Approve & Send'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === 'gaps' && (
        <div className="space-y-4">
          {gapsLoading ? (
            <div className="liquid-glass-card rounded-2xl p-10 border border-white/15 flex items-center justify-center gap-3 text-slate-300">
              <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" />
              <span>Loading knowledge gaps...</span>
            </div>
          ) : gaps.length === 0 ? (
            <div className="liquid-glass-card rounded-2xl p-10 border border-white/15 text-center text-slate-400 text-sm">
              No open knowledge base gaps.
            </div>
          ) : (
            <div className="space-y-3">
              {gaps.map((gap) => (
                <div
                  key={gap.id}
                  className="liquid-glass-card rounded-2xl p-4 border border-white/15 flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      {gap.channel && (
                        <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-xs uppercase">
                          {gap.channel}
                        </span>
                      )}
                      <span className="text-xs text-slate-400">
                        {new Date(gap.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="text-sm text-white font-medium">{gap.question}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleIgnoreGap(gap.id)}
                      className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-slate-300 text-xs font-medium"
                    >
                      Ignore
                    </button>
                    <button
                      onClick={() => openCreate(gap.question, gap.id)}
                      className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold"
                    >
                      Create article
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {(subTab === 'articles' || subTab === 'faqs') && (
        <>

      {/* Filters */}
      <div className="liquid-glass-card rounded-2xl p-4 border border-white/15 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) =>
              setFilters((prev) => ({ ...prev, search: e.target.value, page: 1 }))
            }
            placeholder="Search title or content..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm focus:outline-none focus:border-cyan-400"
          />
        </div>

        <select
          value={filters.category}
          onChange={(e) =>
            setFilters((prev) => ({ ...prev, category: e.target.value, page: 1 }))
          }
          className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
        >
          <option value="all">All Categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          value={filters.status}
          onChange={(e) =>
            setFilters((prev) => ({ ...prev, status: e.target.value, page: 1 }))
          }
          className="px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
        >
          <option value="all">All Statuses</option>
          <option value="draft">Draft</option>
          <option value="published">Published</option>
          <option value="archived">Archived</option>
        </select>
      </div>

      {/* Table */}
      <div className="liquid-glass-card rounded-2xl border border-white/15 overflow-hidden">
        {loading ? (
          <div className="p-10 flex items-center justify-center gap-3 text-slate-300">
            <RefreshCw className="w-5 h-5 animate-spin text-cyan-400" />
            <span>Loading articles...</span>
          </div>
        ) : error ? (
          <div className="p-6 flex items-center justify-between gap-4 text-rose-200 bg-rose-500/10">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-rose-400" />
              <span>{error}</span>
            </div>
            <button
              onClick={loadArticles}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium"
            >
              Retry
            </button>
          </div>
        ) : articles.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-sm">
            No knowledge base articles found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.02] text-xs uppercase text-slate-400">
                  <th
                    onClick={() => toggleSort('title')}
                    className="py-3 px-4 cursor-pointer hover:text-white"
                  >
                    <span className="inline-flex items-center gap-1">
                      Title <ArrowUpDown className="w-3 h-3" />
                    </span>
                  </th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Tags</th>
                  <th className="py-3 px-4">Status</th>
                  <th
                    onClick={() => toggleSort('created_at')}
                    className="py-3 px-4 cursor-pointer hover:text-white"
                  >
                    <span className="inline-flex items-center gap-1">
                      Created <ArrowUpDown className="w-3 h-3" />
                    </span>
                  </th>
                  <th
                    onClick={() => toggleSort('updated_at')}
                    className="py-3 px-4 cursor-pointer hover:text-white"
                  >
                    <span className="inline-flex items-center gap-1">
                      Updated <ArrowUpDown className="w-3 h-3" />
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {articles.map((a) => (
                  <tr
                    key={a.id}
                    onClick={() => setSelectedArticle(a)}
                    className="hover:bg-white/[0.04] cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 text-white font-medium max-w-[260px]">
                      <div className="flex items-center gap-2">
                        <span className="truncate">{a.title}</span>
                        {a.source_type === 'document' && (() => {
                          const badge = getExtractionBadge(a.extraction_status);
                          return (
                            <span className={`shrink-0 px-1.5 py-0.5 rounded border text-[10px] font-semibold ${badge.tone}`}>
                              {badge.label}
                            </span>
                          );
                        })()}
                        {isStale90Days(a.last_reviewed_at) && (
                          <span className="shrink-0 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 text-[10px] font-semibold">
                            Stale
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-300 text-xs">
                      {a.category || '—'}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1">
                        {Array.isArray(a.tags) && a.tags.length > 0 ? (
                          a.tags.slice(0, 3).map((tag) => (
                            <span
                              key={tag}
                              className="px-2 py-0.5 rounded-md bg-white/10 text-slate-300 text-xs"
                            >
                              {tag}
                            </span>
                          ))
                        ) : (
                          <span className="text-slate-500 text-xs">—</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs capitalize">
                      <span
                        className={`px-2 py-0.5 rounded-full border ${
                          a.status === 'published'
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                            : a.status === 'archived'
                            ? 'bg-slate-500/20 text-slate-400 border-slate-500/30'
                            : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                        }`}
                      >
                        {a.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-400 text-xs whitespace-nowrap">
                      {new Date(a.created_at).toLocaleDateString()}
                    </td>
                    <td className="py-3 px-4 text-slate-400 text-xs whitespace-nowrap">
                      {a.updated_at ? new Date(a.updated_at).toLocaleDateString() : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        <div className="px-4 py-3 border-t border-white/10 flex items-center justify-between text-xs text-slate-400">
          <span>
            Page {filters.page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              disabled={filters.page <= 1}
              onClick={() => setFilters((prev) => ({ ...prev, page: prev.page - 1 }))}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 text-white"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              disabled={filters.page >= totalPages}
              onClick={() => setFilters((prev) => ({ ...prev, page: prev.page + 1 }))}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 text-white"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
        </>
      )}

      {/* Detail Modal */}
      {selectedArticle && (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-2xl h-full liquid-glass border-l border-white/15 shadow-glass-lg flex flex-col">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-cyan-400" />
                <span className="text-xs uppercase font-semibold text-slate-400">
                  v{selectedArticle.version} · {selectedArticle.status}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => openEdit(selectedArticle)}
                  className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium flex items-center gap-1"
                >
                  <Edit3 className="w-3.5 h-3.5" /> Edit
                </button>
                <button
                  onClick={() => setSelectedArticle(null)}
                  className="p-2 rounded-lg text-slate-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              <div>
                <h2 className="text-xl font-bold text-white">{selectedArticle.title}</h2>
                <p className="text-xs text-slate-400 mt-1">
                  Category: {selectedArticle.category || 'Uncategorized'}
                </p>
              </div>

              {selectedArticle.source_type === 'document' && (
                <div className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span className="text-xs text-slate-200 truncate">
                      {selectedArticle.source_file_name || 'Uploaded document'}
                    </span>
                    {(() => {
                      const badge = getExtractionBadge(selectedArticle.extraction_status);
                      return (
                        <span className={`px-2 py-0.5 rounded-full border text-[11px] ${badge.tone}`}>
                          {badge.label}
                        </span>
                      );
                    })()}
                  </div>
                  {selectedArticle.source_file_path && (
                    <button
                      type="button"
                      disabled={downloadingDoc}
                      onClick={() => handleDownloadDocument(selectedArticle)}
                      className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {downloadingDoc ? 'Preparing...' : 'Download'}
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-2">
                {selectedArticle.status !== 'published' && (
                  <button
                    onClick={() => handleStatusChange(selectedArticle, 'published')}
                    className="px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-300 text-xs font-medium flex items-center gap-1.5"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Publish
                  </button>
                )}
                {selectedArticle.status === 'published' && (
                  <button
                    onClick={() => handleStatusChange(selectedArticle, 'draft')}
                    className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-300 text-xs font-medium"
                  >
                    Unpublish (Draft)
                  </button>
                )}
                {selectedArticle.status !== 'archived' && (
                  <button
                    onClick={() => handleStatusChange(selectedArticle, 'archived')}
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-slate-300 text-xs font-medium flex items-center gap-1.5"
                  >
                    <Archive className="w-3.5 h-3.5" /> Archive
                  </button>
                )}
              </div>

              <div className="p-4 rounded-2xl bg-white/[0.03] border border-white/10">
                <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {selectedArticle.content}
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create/Edit Modal */}
      {isFormOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-2xl liquid-glass rounded-2xl border border-white/15 shadow-glass-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">
                {editingArticle ? 'Edit Article' : 'New Knowledge Base Article'}
              </h2>
              <button
                onClick={() => setIsFormOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Title *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Type
                  </label>
                  <select
                    value={articleType}
                    onChange={(e) => setArticleType(e.target.value as KbArticleType)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  >
                    {ARTICLE_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Category
                  </label>
                  {addingCategory ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={newCategoryName}
                        onChange={(e) => setNewCategoryName(e.target.value)}
                        placeholder="New category..."
                        className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                      />
                      <button
                        type="button"
                        onClick={handleAddCategory}
                        className="px-2.5 py-2 rounded-xl bg-cyan-500/20 text-cyan-300 text-xs font-medium"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => setAddingCategory(false)}
                        className="px-2 py-2 rounded-xl bg-white/10 text-slate-300 text-xs"
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <select
                      value={category}
                      onChange={(e) => {
                        if (e.target.value === '__add__') {
                          setAddingCategory(true);
                        } else {
                          setCategory(e.target.value);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                    >
                      <option value="">Uncategorized</option>
                      {categories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                      <option value="__add__">+ Add category...</option>
                    </select>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as KbArticleStatus)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  >
                    <option value="draft">Draft</option>
                    <option value="published">Published</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </div>

              {articleType === 'faq' && (
                <div className="grid grid-cols-1 gap-4 p-3 rounded-xl bg-white/[0.03] border border-white/10">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      FAQ Question
                    </label>
                    <input
                      type="text"
                      value={question}
                      onChange={(e) => setQuestion(e.target.value)}
                      placeholder="What is the customer asking?"
                      className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      Short Answer
                    </label>
                    <textarea
                      rows={2}
                      value={shortAnswer}
                      onChange={(e) => setShortAnswer(e.target.value)}
                      placeholder="Concise direct answer..."
                      className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="faq, billing, sla"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Keywords (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={keywordsInput}
                    onChange={(e) => setKeywordsInput(e.target.value)}
                    placeholder="refund, invoice, cancellation"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  />
                </div>
              </div>

              {/* <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-white/[0.03] border border-white/10 text-xs text-slate-300">
                <span>
                  Last reviewed:{' '}
                  {lastReviewedAt ? new Date(lastReviewedAt).toLocaleDateString() : 'Never'}
                  {isStale90Days(lastReviewedAt) && (
                    <span className="ml-2 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      Stale (&gt;90d)
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setLastReviewedAt(new Date().toISOString())}
                  className="px-3 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-300 font-medium"
                >
                  Mark reviewed
                </button>
              </div> */}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Content *
                </label>
                <textarea
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  rows={6}
                  required
                  className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-slate-200 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold flex items-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  {saving ? 'Saving...' : 'Save Article'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Upload Document Modal */}
      {isUploadOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="w-full max-w-lg liquid-glass rounded-2xl border border-white/15 shadow-glass-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Upload className="w-4 h-4 text-cyan-400" />
                Upload Document
              </h2>
              <button
                type="button"
                onClick={() => setIsUploadOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleUploadDocument} className="p-6 space-y-4">
              {uploadError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-sm">
                  {uploadError}
                </div>
              )}

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0] || null;
                  handleSelectUploadFile(file);
                }}
                className={`p-6 rounded-2xl border-2 border-dashed text-center transition-colors ${
                  isDragging
                    ? 'border-cyan-400 bg-cyan-500/10'
                    : 'border-white/15 bg-white/[0.02] hover:border-white/30'
                }`}
              >
                <Upload className="w-8 h-8 text-cyan-400 mx-auto mb-2" />
                <p className="text-sm text-slate-200 font-medium">
                  Drag and drop a document here, or click to browse
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Supported: PDF, DOCX, TXT (max 10 MB)
                </p>
                <input
                  type="file"
                  accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                  onChange={(e) => handleSelectUploadFile(e.target.files?.[0] || null)}
                  className="mt-3 block w-full text-xs text-slate-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:bg-white/10 file:text-white hover:file:bg-white/15 cursor-pointer"
                />
                {uploadFile && (
                  <div className="mt-3 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-cyan-500/15 border border-cyan-500/30 text-xs text-cyan-200">
                    <FileText className="w-3.5 h-3.5" />
                    <span>{uploadFile.name}</span>
                    <span className="text-slate-400">
                      ({(uploadFile.size / (1024 * 1024)).toFixed(2)} MB)
                    </span>
                  </div>
                )}
              </div>

              <div className="pt-2 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setIsUploadOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/10 text-slate-200 text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading || !uploadFile}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-sm font-semibold flex items-center gap-2 disabled:opacity-50"
                >
                  <Upload className="w-4 h-4" />
                  {uploading ? 'Uploading...' : 'Upload Document'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
