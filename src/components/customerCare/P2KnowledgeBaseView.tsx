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
} from 'lucide-react';
import {
  CcKbArticle,
  CcKbFilters,
  KbArticleStatus,
} from '../../types/customerCare';
import {
  createKbArticle,
  fetchKbArticles,
  updateKbArticle,
  updateKbArticleStatus,
} from '../../lib/customerCareApi';

interface P2KnowledgeBaseViewProps {
  organisationId: string;
}

export const P2KnowledgeBaseView: React.FC<P2KnowledgeBaseViewProps> = ({
  organisationId,
}) => {
  const [filters, setFilters] = useState<CcKbFilters>({
    search: '',
    category: 'all',
    status: 'all',
    sortBy: 'updated_at',
    sortDir: 'desc',
    page: 1,
    pageSize: 12,
  });

  const [articles, setArticles] = useState<CcKbArticle[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedArticle, setSelectedArticle] = useState<CcKbArticle | null>(null);
  const [editingArticle, setEditingArticle] = useState<CcKbArticle | null>(null);
  const [isFormOpen, setIsFormOpen] = useState(false);

  // Form state
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [category, setCategory] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [status, setStatus] = useState<KbArticleStatus>('draft');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadArticles = useCallback(async () => {
    if (!organisationId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchKbArticles(organisationId, filters);
      setArticles(res.articles);
      setTotalCount(res.totalCount);
    } catch (err: any) {
      setError(err?.message || 'Failed to load knowledge base articles.');
    } finally {
      setLoading(false);
    }
  }, [organisationId, filters]);

  useEffect(() => {
    loadArticles();
  }, [loadArticles]);

  const categories = Array.from(
    new Set(articles.map((a) => a.category).filter(Boolean) as string[])
  );

  const openCreate = () => {
    setEditingArticle(null);
    setTitle('');
    setContent('');
    setCategory('');
    setTagsInput('');
    setStatus('draft');
    setFormError(null);
    setIsFormOpen(true);
  };

  const openEdit = (article: CcKbArticle) => {
    setEditingArticle(article);
    setTitle(article.title);
    setContent(article.content);
    setCategory(article.category || '');
    setTagsInput(Array.isArray(article.tags) ? article.tags.join(', ') : '');
    setStatus(article.status);
    setFormError(null);
    setIsFormOpen(true);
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
        });
      }
      setIsFormOpen(false);
      loadArticles();
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save article.');
    } finally {
      setSaving(false);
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
            {totalCount} article{totalCount === 1 ? '' : 's'} · Only published articles are exposed to backend integrations
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={loadArticles}
            className="px-3.5 py-2 rounded-xl liquid-glass border border-white/15 text-slate-200 hover:text-white hover:bg-white/10 text-sm font-medium flex items-center gap-2"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
          <button
            onClick={openCreate}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white text-sm font-semibold flex items-center gap-2 shadow-glass-glow"
          >
            <Plus className="w-4 h-4" />
            New Article
          </button>
        </div>
      </div>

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
                    <td className="py-3 px-4 text-white font-medium max-w-[260px] truncate">
                      {a.title}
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

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Category
                  </label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    placeholder="e.g. Billing, Onboarding"
                    className="w-full px-3 py-2 rounded-xl bg-slate-900/80 border border-white/15 text-white text-sm"
                  />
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
    </div>
  );
};
