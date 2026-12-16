import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  FolderPlus,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Tag,
  Trash2,
  Upload,
  UserPlus,
  Users,
  X
} from 'lucide-react';
import { useStaffCan } from '../../lib/lms';
import { Course } from '../../types';
import {
  AudienceList,
  ContactTag,
  ImportPreviewResult,
  MarketingContact,
  marketingApi
} from '../../utils/marketingApi';

const STATUS_BADGE: Record<MarketingContact['status'], { label: string; cls: string }> = {
  subscribed: { label: 'Đang nhận tin', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  unsubscribed: { label: 'Đã hủy nhận tin', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  bounced: { label: 'Email lỗi (Bounce)', cls: 'bg-red-50 text-red-700 border-red-200' },
  complained: { label: 'Báo spam', cls: 'bg-rose-50 text-rose-700 border-rose-200' }
};

export const AudiencePage: React.FC<{ courses: Course[] }> = ({ courses }) => {
  const canManage = useStaffCan('marketing.audience');
  const [lists, setLists] = useState<AudienceList[]>([]);
  const [tags, setTags] = useState<ContactTag[]>([]);
  const [contacts, setContacts] = useState<MarketingContact[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [selectedList, setSelectedList] = useState('');
  const [selectedTag, setSelectedTag] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const [toast, setToast] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const notify = (tone: 'ok' | 'error', text: string) => {
    setToast({ tone, text });
    setTimeout(() => setToast(null), 4000);
  };

  // Modals
  const [showImport, setShowImport] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<ImportPreviewResult | null>(null);
  const [importListId, setImportListId] = useState('');
  const [importNewListName, setImportNewListName] = useState('');
  const [importTags, setImportTags] = useState('');
  const [importSource, setImportSource] = useState('');
  const [importing, setImporting] = useState(false);

  const [showNewList, setShowNewList] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [newListSource, setNewListSource] = useState('');

  const [showSync, setShowSync] = useState<AudienceList | null>(null);
  const [syncScope, setSyncScope] = useState<'all' | 'unpaid' | 'enrolled'>('unpaid');
  const [syncing, setSyncing] = useState(false);

  const [promoteContact, setPromoteContact] = useState<MarketingContact | null>(null);
  const [promoteCourseId, setPromoteCourseId] = useState('');
  const [promoteNote, setPromoteNote] = useState('');
  const [promoting, setPromoting] = useState(false);

  const [showAddContact, setShowAddContact] = useState(false);
  const [newContact, setNewContact] = useState({
    email: '',
    fullName: '',
    phone: '',
    area: '',
    university: '',
    organization: '',
    source: 'Nhập tay'
  });

  const loadMeta = useCallback(async () => {
    const [l, t] = await Promise.all([marketingApi.listAudienceLists(), marketingApi.listTags()]);
    setLists(l);
    setTags(t);
  }, []);

  const loadContacts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await marketingApi.listContacts({
        list: selectedList,
        tag: selectedTag,
        status: statusFilter,
        search
      });
      setContacts(res.results);
      setTotalCount(res.count);
      setSelectedIds(new Set());
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không tải được danh sách tiềm năng');
    } finally {
      setLoading(false);
    }
  }, [selectedList, selectedTag, statusFilter, search]);

  useEffect(() => {
    loadMeta().catch(() => undefined);
  }, [loadMeta]);

  useEffect(() => {
    loadContacts();
  }, [loadContacts]);

  const handleCreateList = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListName.trim()) return;
    try {
      await marketingApi.createAudienceList({ name: newListName.trim(), source: newListSource.trim() });
      setNewListName('');
      setNewListSource('');
      setShowNewList(false);
      await loadMeta();
      notify('ok', 'Đã tạo danh sách mới.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không tạo được danh sách');
    }
  };

  const handleFileChange = async (file: File | null) => {
    setImportFile(file);
    setImportPreview(null);
    if (!file) return;
    setImporting(true);
    try {
      const res = await marketingApi.previewImport(file);
      setImportPreview(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không đọc được file Excel/CSV');
    } finally {
      setImporting(false);
    }
  };

  const handleCommitImport = async () => {
    if (!importFile) return;
    setImporting(true);
    try {
      const batch = await marketingApi.commitImport({
        file: importFile,
        targetListId: importListId || undefined,
        newListName: !importListId ? importNewListName.trim() : undefined,
        tags: importTags,
        source: importSource.trim() || 'Import Excel',
        updateExisting: true
      });
      setShowImport(false);
      setImportFile(null);
      setImportPreview(null);
      setImportNewListName('');
      setImportTags('');
      await Promise.all([loadMeta(), loadContacts()]);
      notify('ok', `Đã import xong: +${batch.createdCount} mới, ${batch.updatedCount} cập nhật, ${batch.invalidCount} lỗi.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Import thất bại');
    } finally {
      setImporting(false);
    }
  };

  const handleSyncLearners = async () => {
    if (!showSync) return;
    setSyncing(true);
    try {
      const res = await marketingApi.syncLearnersToList(showSync.id, {
        scope: syncScope,
        tags: [syncScope === 'enrolled' ? 'Cựu học viên' : syncScope === 'unpaid' ? 'Chưa mua' : 'CRM Học viên']
      });
      setShowSync(null);
      await Promise.all([loadMeta(), loadContacts()]);
      notify('ok', `Đồng bộ CRM xong: +${res.created} mới, ${res.updated} cập nhật.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Đồng bộ thất bại');
    } finally {
      setSyncing(false);
    }
  };

  const handlePromote = async () => {
    if (!promoteContact) return;
    setPromoting(true);
    try {
      const res = await marketingApi.promoteToLead(promoteContact.id, {
        courseId: promoteCourseId || undefined,
        note: promoteNote.trim()
      });
      setPromoteContact(null);
      setPromoteCourseId('');
      setPromoteNote('');
      await Promise.all([loadMeta(), loadContacts()]);
      notify('ok', `Đã tạo Lead tư vấn ${res.orderCode} trong Pipeline CRM.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không chuyển được sang Lead');
    } finally {
      setPromoting(false);
    }
  };

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await marketingApi.createContact({
        ...newContact,
        listIds: selectedList ? [selectedList] : []
      });
      setShowAddContact(false);
      setNewContact({ email: '', fullName: '', phone: '', area: '', university: '', organization: '', source: 'Nhập tay' });
      await Promise.all([loadMeta(), loadContacts()]);
      notify('ok', 'Đã thêm liên hệ tiềm năng.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không thêm được liên hệ');
    }
  };

  const handleBulk = async (action: 'add_tags' | 'unsubscribe' | 'resubscribe') => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    let tagInput: string[] | undefined;
    if (action === 'add_tags') {
      const raw = window.prompt('Nhập tên nhãn muốn gắn (phân tách dấu phẩy):');
      if (!raw?.trim()) return;
      tagInput = raw.split(',').map((s) => s.trim()).filter(Boolean);
    }
    try {
      const res = await marketingApi.bulkContacts({ contactIds: ids, action, tags: tagInput });
      await Promise.all([loadMeta(), loadContacts()]);
      notify('ok', `Đã cập nhật ${res.updated} liên hệ.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Thao tác hàng loạt thất bại');
    }
  };

  const toggleAll = () => {
    if (selectedIds.size === contacts.length) setSelectedIds(new Set());
    else setSelectedIds(new Set(contacts.map((c) => c.id)));
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Kho Data Tiềm năng (CRM Audience)</h2>
            <p className="text-xs text-slate-500">
              Quản lý danh sách tiềm năng import từ Excel/CSV &amp; đồng bộ CRM để chạy Email Marketing — tách biệt với Pipeline tư vấn bán hàng.
            </p>
          </div>
        </div>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setShowAddContact(true)}
              className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-bold flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Thêm liên hệ
            </button>
            <button
              type="button"
              onClick={() => setShowImport(true)}
              className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-indigo-700 cursor-pointer shadow-xs"
            >
              <FileSpreadsheet className="w-4 h-4" /> Import Excel / CSV
            </button>
          </div>
        )}
      </div>

      {toast && (
        <div
          className={`text-xs font-semibold px-4 py-2.5 rounded-xl flex items-center justify-between shadow-sm ${
            toast.tone === 'ok' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
          }`}
        >
          <span className="flex items-center gap-2">
            {toast.tone === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {toast.text}
          </span>
          <button type="button" onClick={() => setToast(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Sidebar: Lists & Tags */}
        <div className="lg:col-span-3 space-y-4">
          <div className="bg-white rounded-3xl border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">Danh sách ({lists.length})</span>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setShowNewList(true)}
                  className="text-indigo-600 hover:text-indigo-800 text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" /> Tạo mới
                </button>
              )}
            </div>
            <div className="space-y-1 text-xs">
              <button
                type="button"
                onClick={() => setSelectedList('')}
                className={`w-full text-left px-3 py-2 rounded-xl flex items-center justify-between cursor-pointer ${
                  !selectedList ? 'bg-indigo-50 text-indigo-700 font-bold' : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>Tất cả liên hệ</span>
              </button>
              {lists.map((l) => (
                <div
                  key={l.id}
                  className={`group px-3 py-2 rounded-xl flex items-center justify-between gap-1 ${
                    selectedList === l.id ? 'bg-indigo-50 text-indigo-700 font-bold' : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <button type="button" onClick={() => setSelectedList(l.id)} className="flex-1 text-left truncate cursor-pointer">
                    {l.name}
                  </button>
                  <span className="text-[11px] text-slate-500 font-mono">{l.subscribedCount}/{l.contactCount}</span>
                  {canManage && (
                    <button
                      type="button"
                      title="Đồng bộ học viên CRM vào danh sách này"
                      onClick={() => setShowSync(l)}
                      className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-slate-200 p-4 space-y-3">
            <span className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-indigo-600" /> Nhãn phân loại ({tags.length})
            </span>
            <div className="flex flex-wrap gap-1.5">
              {selectedTag && (
                <button
                  type="button"
                  onClick={() => setSelectedTag('')}
                  className="px-2.5 py-1 rounded-lg bg-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                >
                  Bỏ lọc nhãn ×
                </button>
              )}
              {tags.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedTag(selectedTag === t.id ? '' : t.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                    selectedTag === t.id
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {t.name} ({t.contactCount})
                </button>
              ))}
              {!tags.length && <span className="text-[11px] text-slate-400">Chưa có nhãn nào.</span>}
            </div>
          </div>
        </div>

        {/* Right: Contacts Table */}
        <div className="lg:col-span-9 bg-white rounded-3xl border border-slate-200 p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm theo email, họ tên, SĐT, trường, công ty…"
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-xs"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-xl text-xs bg-white"
            >
              <option value="">Mọi trạng thái</option>
              <option value="subscribed">Đang nhận tin</option>
              <option value="unsubscribed">Đã hủy đăng ký</option>
              <option value="bounced">Email lỗi (Bounce)</option>
              <option value="complained">Báo spam</option>
            </select>
            <span className="text-xs text-slate-500 font-semibold">Tổng: {totalCount}</span>
          </div>

          {canManage && selectedIds.size > 0 && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-indigo-900">Đã chọn {selectedIds.size} liên hệ</span>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => handleBulk('add_tags')} className="px-3 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-700 font-bold cursor-pointer">
                  + Gắn nhãn
                </button>
                <button type="button" onClick={() => handleBulk('unsubscribe')} className="px-3 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 font-bold cursor-pointer">
                  Hủy nhận tin
                </button>
                <button type="button" onClick={() => handleBulk('resubscribe')} className="px-3 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-700 font-bold cursor-pointer">
                  Bật lại nhận tin
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-xs text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" /> Đang tải dữ liệu…
            </div>
          ) : !contacts.length ? (
            <div className="py-12 text-center text-xs text-slate-500 space-y-2">
              <p>Chưa có liên hệ nào phù hợp bộ lọc.</p>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setShowImport(true)}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" /> Import Excel / CSV ngay
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-[11px] text-slate-500 uppercase border-b border-slate-200">
                  <tr>
                    <th className="py-2 pr-2 w-6">
                      <input type="checkbox" checked={selectedIds.size === contacts.length && contacts.length > 0} onChange={toggleAll} />
                    </th>
                    <th className="py-2">Liên hệ</th>
                    <th className="py-2">Thông tin / Nguồn</th>
                    <th className="py-2">Trạng thái</th>
                    <th className="py-2 text-center">Tương tác</th>
                    <th className="py-2 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {contacts.map((c) => {
                    const badge = STATUS_BADGE[c.status];
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-2">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(c.id)}
                            onChange={() => {
                              const next = new Set(selectedIds);
                              if (next.has(c.id)) next.delete(c.id);
                              else next.add(c.id);
                              setSelectedIds(next);
                            }}
                          />
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="font-bold text-slate-900">{c.fullName || '—'}</div>
                          <div className="font-mono text-[11px] text-slate-600">{c.email}</div>
                          {c.phone && <div className="text-[11px] text-slate-500">{c.phone}</div>}
                        </td>
                        <td className="py-2.5 pr-3 space-y-1">
                          <div className="text-[11px] text-slate-600">
                            {[c.university, c.organization, c.area].filter(Boolean).join(' · ') || c.source || '—'}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {c.learnerCode && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-[10px] font-bold">
                                CRM: {c.learnerCode}
                              </span>
                            )}
                            {c.tags.map((t) => (
                              <span key={t.id} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px]">
                                #{t.name}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-2.5 text-center">
                          <div className="font-bold text-slate-800">{c.engagementScore} đ</div>
                          <div className="text-[10px] text-slate-500">
                            Mở: {c.openCount} · Click: {c.clickCount}
                          </div>
                        </td>
                        <td className="py-2.5 text-right whitespace-nowrap">
                          {canManage && (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPromoteContact(c)}
                                className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold hover:bg-emerald-100 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <UserPlus className="w-3 h-3" /> Tạo Lead
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  if (!window.confirm(`Xóa liên hệ ${c.email}?`)) return;
                                  await marketingApi.deleteContact(c.id);
                                  loadContacts();
                                }}
                                className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Modal: Import Excel / CSV */}
      {showImport && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-indigo-600" /> Import Data Tiềm năng (Excel / CSV)
              </h3>
              <button type="button" onClick={() => setShowImport(false)} className="cursor-pointer"><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="space-y-3 text-xs">
              <div className="bg-slate-50 border border-dashed border-slate-300 rounded-2xl p-4 text-center space-y-2">
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                  className="text-xs"
                />
                <p className="text-[11px] text-slate-500">
                  Hỗ trợ <code>.xlsx</code> và <code>.csv</code> (tối đa 5 MB). Tự động nhận diện các cột: Email, Họ tên, SĐT, Khu vực, Trường, Ngành, Công ty, Tag…
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const csv =
                      '\uFEFFHọ và tên,Email,SĐT,Khu vực,Trường,Ngành,Công ty,Tag\n' +
                      'Nguyễn Văn An,nguyenvanan@example.com,0912345678,Hà Nội,ĐH Kinh tế Quốc dân,Tài chính Ngân hàng,,sv-nam-4\n';
                    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'mau-import-data-tiem-nang-twings.csv';
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className="text-[11px] font-bold text-indigo-700 hover:underline cursor-pointer"
                >
                  ↓ Tải file mẫu (.csv chuẩn tiếng Việt cho Excel)
                </button>
              </div>

              {importing && (
                <div className="text-center py-4 text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin mx-auto mb-1" /> Đang phân tích file…
                </div>
              )}

              {importPreview && (
                <div className={`rounded-2xl border p-4 space-y-2 ${importPreview.ok ? 'border-emerald-200 bg-emerald-50/50' : 'border-red-200 bg-red-50'}`}>
                  {!importPreview.ok ? (
                    <div className="text-red-700 font-bold">{importPreview.detail}</div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                        <div className="bg-white rounded-xl p-2 border border-slate-200">
                          <div className="text-[10px] text-slate-500">Tổng dòng</div>
                          <div className="font-bold text-sm">{importPreview.totalRows}</div>
                        </div>
                        <div className="bg-white rounded-xl p-2 border border-emerald-200">
                          <div className="text-[10px] text-emerald-600">Thêm mới</div>
                          <div className="font-bold text-sm text-emerald-700">{importPreview.newCount}</div>
                        </div>
                        <div className="bg-white rounded-xl p-2 border border-blue-200">
                          <div className="text-[10px] text-blue-600">Đã có (cập nhật)</div>
                          <div className="font-bold text-sm text-blue-700">{importPreview.existingCount}</div>
                        </div>
                        <div className="bg-white rounded-xl p-2 border border-amber-200">
                          <div className="text-[10px] text-amber-600">Lỗi / Trùng file</div>
                          <div className="font-bold text-sm text-amber-700">
                            {(importPreview.invalidCount || 0) + (importPreview.duplicateInFile || 0)}
                          </div>
                        </div>
                      </div>
                      {!!importPreview.suppressedCount && (
                        <p className="text-[11px] text-amber-800">
                          Lưu ý: có <strong>{importPreview.suppressedCount}</strong> email trước đó đã hủy đăng ký/bounce — hệ thống giữ nguyên trạng thái chặn gửi.
                        </p>
                      )}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                        <div>
                          <label className="font-bold text-slate-700 block mb-1">Đưa vào Danh sách có sẵn</label>
                          <select
                            value={importListId}
                            onChange={(e) => setImportListId(e.target.value)}
                            className="w-full p-2 border border-slate-300 rounded-xl bg-white"
                          >
                            <option value="">-- Hoặc tạo danh sách mới bên phải --</option>
                            {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="font-bold text-slate-700 block mb-1">Tên danh sách mới</label>
                          <input
                            value={importNewListName}
                            onChange={(e) => setImportNewListName(e.target.value)}
                            disabled={Boolean(importListId)}
                            placeholder="VD: SV ĐH Kinh tế Quốc dân T12/2026"
                            className="w-full p-2 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
                          />
                        </div>
                        <div>
                          <label className="font-bold text-slate-700 block mb-1">Gắn nhãn mặc định (dấu phẩy)</label>
                          <input
                            value={importTags}
                            onChange={(e) => setImportTags(e.target.value)}
                            placeholder="VD: quan-tam-rb, ha-noi"
                            className="w-full p-2 border border-slate-300 rounded-xl bg-white"
                          />
                        </div>
                        <div>
                          <label className="font-bold text-slate-700 block mb-1">Nguồn dữ liệu</label>
                          <input
                            value={importSource}
                            onChange={(e) => setImportSource(e.target.value)}
                            placeholder="VD: Hội thảo việc làm Banking"
                            className="w-full p-2 border border-slate-300 rounded-xl bg-white"
                          />
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button type="button" onClick={() => setShowImport(false)} className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold cursor-pointer">
                Đóng
              </button>
              <button
                type="button"
                disabled={!importPreview?.ok || importing}
                onClick={handleCommitImport}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                Xác nhận Import ({importPreview?.validCount || 0} dòng hợp lệ)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Create List */}
      {showNewList && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateList} className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl text-xs">
            <h3 className="font-bold text-base text-slate-900">Tạo danh sách tiềm năng mới</h3>
            <div>
              <label className="font-bold block mb-1">Tên danh sách *</label>
              <input required value={newListName} onChange={(e) => setNewListName(e.target.value)} placeholder="VD: Data Hội thảo Tài chính 2026" className="w-full p-2.5 border border-slate-300 rounded-xl" />
            </div>
            <div>
              <label className="font-bold block mb-1">Nguồn thu thập</label>
              <input value={newListSource} onChange={(e) => setNewListSource(e.target.value)} placeholder="VD: Đối tác trường ĐH / Sự kiện" className="w-full p-2.5 border border-slate-300 rounded-xl" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewList(false)} className="px-4 py-2 rounded-xl border border-slate-300 font-bold cursor-pointer">Hủy</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Tạo danh sách</button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Sync CRM Learners */}
      {showSync && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl text-xs">
            <h3 className="font-bold text-base text-slate-900">Đồng bộ học viên CRM vào “{showSync.name}”</h3>
            <div className="space-y-2">
              {[
                { v: 'unpaid', label: 'Lead đã hỏi nhưng chưa đóng học phí (Remarketing)' },
                { v: 'enrolled', label: 'Học viên đã đóng phí / Onboard (Upsell khóa mới)' },
                { v: 'all', label: 'Tất cả học viên có email trong CRM' }
              ].map((o) => (
                <label key={o.v} className="flex items-center gap-2 p-2.5 rounded-xl border border-slate-200 cursor-pointer">
                  <input type="radio" checked={syncScope === o.v} onChange={() => setSyncScope(o.v as typeof syncScope)} />
                  <span>{o.label}</span>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowSync(null)} className="px-4 py-2 rounded-xl border border-slate-300 font-bold cursor-pointer">Hủy</button>
              <button type="button" disabled={syncing} onClick={handleSyncLearners} className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">
                {syncing ? 'Đang đồng bộ…' : 'Đồng bộ ngay'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Promote to CRM Lead */}
      {promoteContact && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-xl text-xs">
            <h3 className="font-bold text-base text-slate-900">Chuyển sang Lead tư vấn (CRM Pipeline)</h3>
            <p className="text-slate-600">
              Tạo hồ sơ mới ở giai đoạn <strong>1. Tiềm năng</strong> cho <strong>{promoteContact.fullName || promoteContact.email}</strong> ({promoteContact.email}).
            </p>
            <div>
              <label className="font-bold block mb-1">Khóa học quan tâm (tùy chọn)</label>
              <select value={promoteCourseId} onChange={(e) => setPromoteCourseId(e.target.value)} className="w-full p-2.5 border border-slate-300 rounded-xl bg-white">
                <option value="">-- Chưa xác định khóa cụ thể --</option>
                {courses.filter((c) => c.status !== 'archived').map((c) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold block mb-1">Ghi chú cho tư vấn viên</label>
              <textarea rows={3} value={promoteNote} onChange={(e) => setPromoteNote(e.target.value)} placeholder="VD: Bấm xem khóa RB từ chiến dịch email T12" className="w-full p-2.5 border border-slate-300 rounded-xl" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPromoteContact(null)} className="px-4 py-2 rounded-xl border border-slate-300 font-bold cursor-pointer">Hủy</button>
              <button type="button" disabled={promoting} onClick={handlePromote} className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">
                {promoting ? 'Đang tạo…' : 'Tạo Lead trong CRM'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add Contact Manually */}
      {showAddContact && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <form onSubmit={handleAddContact} className="bg-white rounded-3xl max-w-md w-full p-6 space-y-3 shadow-xl text-xs">
            <h3 className="font-bold text-base text-slate-900">Thêm liên hệ tiềm năng</h3>
            <input required type="email" value={newContact.email} onChange={(e) => setNewContact({ ...newContact, email: e.target.value })} placeholder="Email *" className="w-full p-2.5 border border-slate-300 rounded-xl" />
            <input value={newContact.fullName} onChange={(e) => setNewContact({ ...newContact, fullName: e.target.value })} placeholder="Họ và tên" className="w-full p-2.5 border border-slate-300 rounded-xl" />
            <input value={newContact.phone} onChange={(e) => setNewContact({ ...newContact, phone: e.target.value })} placeholder="Số điện thoại" className="w-full p-2.5 border border-slate-300 rounded-xl" />
            <input value={newContact.area} onChange={(e) => setNewContact({ ...newContact, area: e.target.value })} placeholder="Khu vực (VD: Hà Nội)" className="w-full p-2.5 border border-slate-300 rounded-xl" />
            <input value={newContact.university} onChange={(e) => setNewContact({ ...newContact, university: e.target.value })} placeholder="Trường học / Đơn vị" className="w-full p-2.5 border border-slate-300 rounded-xl" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddContact(false)} className="px-4 py-2 rounded-xl border border-slate-300 font-bold cursor-pointer">Hủy</button>
              <button type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold cursor-pointer">Lưu liên hệ</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

