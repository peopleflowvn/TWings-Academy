import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Eye,
  Loader2,
  Mail,
  Pause,
  Plus,
  Save,
  Send,
  Trash2,
  X
} from 'lucide-react';
import { useStaffCan } from '../../lib/lms';
import { Course } from '../../types';
import { SandboxedHtmlPreview } from '../../components/cms/SandboxedHtmlPreview';
import {
  AudienceList,
  CampaignReport,
  ContactTag,
  EmailCampaign,
  marketingApi
} from '../../utils/marketingApi';

const STATUS_BADGE: Record<EmailCampaign['status'], { label: string; cls: string }> = {
  draft: { label: 'Bản nháp', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
  scheduled: { label: 'Đã lên lịch', cls: 'bg-blue-50 text-blue-700 border-blue-200' },
  sending: { label: 'Đang gửi…', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  paused: { label: 'Tạm dừng', cls: 'bg-orange-50 text-orange-700 border-orange-200' },
  sent: { label: 'Đã gửi xong', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  cancelled: { label: 'Đã hủy', cls: 'bg-red-50 text-red-700 border-red-200' }
};

const DEFAULT_BODY = `<h2 style="margin:0 0 10px 0;font-size:20px;color:#0F172A;">Chào {{first_name}},</h2>
<p>TWings Academy vừa mở tuyển sinh đợt mới cho các khóa đào tạo thực chiến Tài chính – Ngân hàng.</p>
<p>Mời bạn tham khảo các chương trình nổi bật dưới đây:</p>
{{courses}}
<p>Nếu cần tư vấn lộ trình phù hợp, hãy trả lời trực tiếp email này hoặc gọi hotline <strong>{{hotline}}</strong>.</p>`;

export const EmailCampaignsPage: React.FC<{ courses: Course[] }> = ({ courses }) => {
  const canEdit = useStaffCan('marketing.campaign_edit');
  const canSend = useStaffCan('marketing.campaign_send');

  const [campaigns, setCampaigns] = useState<EmailCampaign[]>([]);
  const [lists, setLists] = useState<AudienceList[]>([]);
  const [tags, setTags] = useState<ContactTag[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState<EmailCampaign | null>(null);
  const [saving, setSaving] = useState(false);

  const [previewHtml, setPreviewHtml] = useState('');
  const [previewSubject, setPreviewSubject] = useState('');
  const [testEmail, setTestEmail] = useState('');
  const [testing, setTesting] = useState(false);
  const [sending, setSending] = useState(false);
  const [report, setReport] = useState<CampaignReport | null>(null);

  const [toast, setToast] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const notify = (tone: 'ok' | 'error', text: string) => {
    setToast({ tone, text });
    setTimeout(() => setToast(null), 4500);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, lRes, tRes] = await Promise.all([
        marketingApi.listCampaigns(),
        marketingApi.listAudienceLists(),
        marketingApi.listTags()
      ]);
      setCampaigns(cRes.results);
      setLists(lRes);
      setTags(tRes);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không tải được danh sách chiến dịch');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreate = async () => {
    try {
      const created = await marketingApi.createCampaign({
        name: `Chiến dịch khóa học ${new Date().toLocaleDateString('vi-VN')}`,
        subject: 'Mở đăng ký khóa học thực chiến Ngân hàng | TWings Academy',
        previewText: 'Ưu đãi học phí & lịch khai giảng mới nhất',
        htmlBody: DEFAULT_BODY,
        brand: 'twings',
        excludeEnrolledFeatured: true
      });
      await loadAll();
      setActive(created);
      notify('ok', 'Đã tạo chiến dịch bản nháp.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không tạo được chiến dịch');
    }
  };

  const handleSave = async () => {
    if (!active) return;
    setSaving(true);
    try {
      const updated = await marketingApi.updateCampaign(active.id, {
        name: active.name,
        subject: active.subject,
        previewText: active.previewText,
        htmlBody: active.htmlBody,
        brand: active.brand,
        featuredCourseIds: active.featuredCourseIds,
        targetListIds: active.targetListIds,
        targetTagIds: active.targetTagIds,
        excludeListIds: active.excludeListIds,
        excludeTagIds: active.excludeTagIds,
        excludeEnrolledFeatured: active.excludeEnrolledFeatured,
        throttleSeconds: active.throttleSeconds
      });
      setActive(updated);
      await loadAll();
      notify('ok', 'Đã lưu chiến dịch.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Lưu chiến dịch thất bại');
    } finally {
      setSaving(false);
    }
  };

  const handlePreview = async () => {
    if (!active) return;
    try {
      if (canEdit && (active.status === 'draft' || active.status === 'scheduled' || active.status === 'paused')) {
        await handleSave();
      }
      const res = await marketingApi.previewCampaign(active.id);
      setPreviewSubject(res.subject);
      setPreviewHtml(res.html);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không xem trước được');
    }
  };

  const handleTestSend = async () => {
    if (!active || !testEmail.trim()) return;
    setTesting(true);
    try {
      const res = await marketingApi.testSendCampaign(active.id, testEmail.trim());
      notify(
        'ok',
        res.status === 'sent'
          ? `Đã gửi thư thử tới ${testEmail.trim()}.`
          : 'Chế độ mô phỏng: chưa cấu hình kênh gửi email thật.'
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gửi thử thất bại');
    } finally {
      setTesting(false);
    }
  };

  const handleSendNow = async () => {
    if (!active) return;
    if (
      !window.confirm(
        `Gửi chiến dịch “${active.name}” tới khoảng ${active.estimatedRecipients} người nhận hợp lệ? (Hệ thống tự động loại người đã hủy đăng ký và gắn link Unsubscribe 1-click.)`
      )
    ) {
      return;
    }
    setSending(true);
    try {
      const updated = await marketingApi.sendCampaign(active.id);
      setActive(updated);
      await loadAll();
      notify('ok', `Chiến dịch đang gửi / đã hoàn tất (${updated.sentCount}/${updated.totalRecipients}).`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không gửi được chiến dịch');
    } finally {
      setSending(false);
    }
  };

  const toggleId = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const isEditable = active && ['draft', 'scheduled', 'paused'].includes(active.status) && canEdit;

  return (
    <div className="space-y-5">
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <Mail className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Chiến dịch Email Marketing</h2>
            <p className="text-xs text-slate-500">
              Soạn thư quảng cáo khóa học, chọn nhóm data tiềm năng, tự động gắn UTM + theo dõi lượt click &amp; link hủy đăng ký 1-click.
            </p>
          </div>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={handleCreate}
            className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-indigo-700 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Tạo chiến dịch mới
          </button>
        )}
      </div>

      {toast && (
        <div
          className={`text-xs font-semibold px-4 py-2.5 rounded-xl flex items-center justify-between shadow-sm ${toast.tone === 'ok' ? 'bg-emerald-600 text-white' : 'bg-red-600 text-white'
            }`}
        >
          <span className="flex items-center gap-2">
            {toast.tone === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
            {toast.text}
          </span>
          <button type="button" onClick={() => setToast(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
      )}

      {active ? (
        /* Campaign Editor & Preview */
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                setActive(null);
                setPreviewHtml('');
              }}
              className="text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              ← Quay lại danh sách chiến dịch
            </button>
            <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${STATUS_BADGE[active.status].cls}`}>
              {STATUS_BADGE[active.status].label}
            </span>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className="xl:col-span-7 bg-white rounded-3xl border border-slate-200 p-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="font-bold text-slate-700 block mb-1">Tên chiến dịch (nội bộ)</label>
                  <input
                    disabled={!isEditable}
                    value={active.name}
                    onChange={(e) => setActive({ ...active, name: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl disabled:bg-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="font-bold text-slate-700 block mb-1">Tiêu đề email (Subject)</label>
                  <input
                    disabled={!isEditable}
                    value={active.subject}
                    onChange={(e) => setActive({ ...active, subject: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Dòng tóm tắt (Preview text)</label>
                  <input
                    disabled={!isEditable}
                    value={active.previewText}
                    onChange={(e) => setActive({ ...active, previewText: e.target.value })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Thương hiệu gửi</label>
                  <select
                    disabled={!isEditable}
                    value={active.brand}
                    onChange={(e) => setActive({ ...active, brand: e.target.value as 'twings' | 'corporate' })}
                    className="w-full p-2.5 border border-slate-300 rounded-xl bg-white disabled:bg-slate-100"
                  >
                    <option value="twings">TWings Academy (B2C)</option>
                    <option value="corporate">TNTalent (Doanh nghiệp)</option>
                  </select>
                </div>
              </div>

              {/* Target Lists & Tags */}
              <div className="border-t border-slate-100 pt-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">1. Đối tượng nhận (Kho Data Tiềm năng)</span>
                  <span className="text-[11px] font-bold text-indigo-700">
                    Ước tính nhận: {active.estimatedRecipients} liên hệ hợp lệ
                  </span>
                </div>
                <div>
                  <div className="text-[11px] font-semibold text-slate-500 mb-1.5">Chọn danh sách nhận:</div>
                  <div className="flex flex-wrap gap-1.5">
                    {lists.map((l) => {
                      const picked = active.targetListIds.includes(l.id);
                      return (
                        <button
                          key={l.id}
                          type="button"
                          disabled={!isEditable}
                          onClick={() => setActive({ ...active, targetListIds: toggleId(active.targetListIds, l.id) })}
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${picked ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 text-slate-700 border-slate-200'
                            }`}
                        >
                          {l.name} ({l.subscribedCount})
                        </button>
                      );
                    })}
                  </div>
                </div>
                {tags.length > 0 && (
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500 mb-1.5">Hoặc chọn theo nhãn (Tag):</div>
                    <div className="flex flex-wrap gap-1.5">
                      {tags.map((t) => {
                        const picked = active.targetTagIds.includes(t.id);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            disabled={!isEditable}
                            onClick={() => setActive({ ...active, targetTagIds: toggleId(active.targetTagIds, t.id) })}
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${picked ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-700 border-slate-200'
                              }`}
                          >
                            #{t.name} ({t.contactCount})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Featured Courses */}
              <div className="border-t border-slate-100 pt-4 space-y-2">
                <div className="font-bold text-slate-900">2. Khóa học quảng bá (tự chèn thẻ khóa học vào <code>{'{{courses}}'}</code>)</div>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                  {courses.filter((c) => c.status === 'published').map((c) => {
                    const picked = active.featuredCourseIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={!isEditable}
                        onClick={() => setActive({ ...active, featuredCourseIds: toggleId(active.featuredCourseIds, c.id) })}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${picked ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                      >
                        {c.title}
                      </button>
                    );
                  })}
                </div>
                <label className="flex items-center gap-2 text-[11px] text-slate-600 pt-1">
                  <input
                    type="checkbox"
                    disabled={!isEditable}
                    checked={active.excludeEnrolledFeatured}
                    onChange={(e) => setActive({ ...active, excludeEnrolledFeatured: e.target.checked })}
                  />
                  Tự động loại trừ học viên đã đóng phí các khóa học trên
                </label>
              </div>

              {/* Body */}
              <div className="border-t border-slate-100 pt-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">3. Nội dung HTML</span>
                  <div className="flex flex-wrap gap-1">
                    {['{{full_name}}', '{{first_name}}', '{{area}}', '{{courses}}'].map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        disabled={!isEditable}
                        onClick={() => setActive({ ...active, htmlBody: `${active.htmlBody} ${tag}` })}
                        className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] hover:bg-slate-200 cursor-pointer"
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                </div>
                <textarea
                  rows={10}
                  disabled={!isEditable}
                  value={active.htmlBody}
                  onChange={(e) => setActive({ ...active, htmlBody: e.target.value })}
                  className="w-full p-3 border border-slate-300 rounded-xl font-mono text-xs disabled:bg-slate-100"
                />
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <div className="flex flex-wrap gap-2">
                  {isEditable && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSave}
                      className="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" /> {saving ? 'Đang lưu…' : 'Lưu bản nháp'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handlePreview}
                    className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 font-bold flex items-center gap-1.5 hover:bg-slate-50 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" /> Xem trước
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {canSend && ['draft', 'scheduled', 'paused'].includes(active.status) && (
                    <button
                      type="button"
                      disabled={sending}
                      onClick={handleSendNow}
                      className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-bold flex items-center gap-1.5 hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" /> {sending ? 'Đang gửi…' : 'Gửi chiến dịch ngay'}
                    </button>
                  )}
                  {canSend && active.status === 'sending' && (
                    <button
                      type="button"
                      onClick={async () => {
                        const u = await marketingApi.pauseCampaign(active.id);
                        setActive(u);
                        loadAll();
                      }}
                      className="px-3.5 py-2 rounded-xl bg-amber-500 text-white font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pause className="w-3.5 h-3.5" /> Tạm dừng
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Test Send + Preview */}
            <div className="xl:col-span-5 space-y-4">
              {canEdit && (
                <div className="bg-white rounded-3xl border border-slate-200 p-4 space-y-2 text-xs">
                  <div className="font-bold text-slate-900">Gửi email thử trước khi phát</div>
                  <div className="flex gap-2">
                    <input
                      type="email"
                      value={testEmail}
                      onChange={(e) => setTestEmail(e.target.value)}
                      placeholder="nhansu@twings.edu.vn"
                      className="flex-1 p-2 border border-slate-300 rounded-xl"
                    />
                    <button
                      type="button"
                      disabled={testing || !testEmail.trim()}
                      onClick={handleTestSend}
                      className="px-3.5 py-2 rounded-xl border border-indigo-300 text-indigo-700 font-bold hover:bg-indigo-50 cursor-pointer disabled:opacity-50"
                    >
                      {testing ? 'Đang gửi…' : 'Gửi thử'}
                    </button>
                  </div>
                </div>
              )}

              <div className="bg-white rounded-3xl border border-slate-200 p-4 space-y-2">
                <div className="text-xs font-bold text-slate-900">
                  Xem trước email {previewSubject && <span className="font-normal text-slate-500">· {previewSubject}</span>}
                </div>
                {previewHtml ? (
                  <SandboxedHtmlPreview html={previewHtml} className="w-full h-[540px] border border-slate-200 rounded-2xl" />
                ) : (
                  <div className="h-[320px] rounded-2xl border border-dashed border-slate-200 flex items-center justify-center text-xs text-slate-400">
                    Bấm “Xem trước” để hiển thị khung email &amp; thẻ khóa học.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Campaign List */
        <div className="bg-white rounded-3xl border border-slate-200 p-5">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" /> Đang tải chiến dịch…
            </div>
          ) : !campaigns.length ? (
            <div className="py-12 text-center text-xs text-slate-500">
              Chưa có chiến dịch Email Marketing nào. Bấm <strong>Tạo chiến dịch mới</strong> để bắt đầu.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-[11px] text-slate-500 uppercase border-b border-slate-200">
                  <tr>
                    <th className="py-2">Chiến dịch</th>
                    <th className="py-2">Trạng thái</th>
                    <th className="py-2 text-center">Đã gửi</th>
                    <th className="py-2 text-center">Mở / Click</th>
                    <th className="py-2 text-center">Hủy tin</th>
                    <th className="py-2 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {campaigns.map((c) => {
                    const badge = STATUS_BADGE[c.status];
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <td className="py-3 pr-3">
                          <button type="button" onClick={() => setActive(c)} className="font-bold text-slate-900 hover:text-indigo-600 text-left cursor-pointer">
                            {c.name}
                          </button>
                          <div className="text-[11px] text-slate-500 truncate max-w-md">{c.subject}</div>
                        </td>
                        <td className="py-3 pr-3">
                          <span className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="py-3 text-center font-mono">
                          {c.status === 'draft' ? `~${c.estimatedRecipients}` : `${c.sentCount}/${c.totalRecipients}`}
                        </td>
                        <td className="py-3 text-center font-mono">
                          {c.openCount} / <strong className="text-indigo-700">{c.clickCount}</strong>
                        </td>
                        <td className="py-3 text-center font-mono text-slate-500">{c.unsubscribeCount}</td>
                        <td className="py-3 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={async () => setReport(await marketingApi.campaignReport(c.id))}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 text-slate-700 text-[11px] font-bold hover:bg-slate-100 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <BarChart3 className="w-3 h-3" /> Báo cáo
                          </button>
                          <button
                            type="button"
                            onClick={() => setActive(c)}
                            className="px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-[11px] font-bold hover:bg-indigo-100 cursor-pointer"
                          >
                            Mở
                          </button>
                          {canEdit && c.status === 'draft' && (
                            <button
                              type="button"
                              onClick={async () => {
                                if (!window.confirm(`Xóa chiến dịch “${c.name}”?`)) return;
                                await marketingApi.deleteCampaign(c.id);
                                loadAll();
                              }}
                              className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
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
      )}

      {/* Report Modal */}
      {report && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 space-y-4 max-h-[85vh] overflow-y-auto shadow-xl text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-bold text-base text-slate-900">Báo cáo: {report.campaign.name}</h3>
              <button type="button" onClick={() => setReport(null)} className="cursor-pointer"><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <div className="text-[10px] text-slate-500">Đã gửi</div>
                <div className="font-bold text-base">{report.campaign.sentCount}/{report.campaign.totalRecipients}</div>
              </div>
              <div className="p-3 rounded-2xl bg-blue-50 border border-blue-200">
                <div className="text-[10px] text-blue-600">Lượt mở</div>
                <div className="font-bold text-base text-blue-700">{report.campaign.openCount}</div>
              </div>
              <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                <div className="text-[10px] text-emerald-600">Người bấm link</div>
                <div className="font-bold text-base text-emerald-700">{report.campaign.clickCount}</div>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200">
                <div className="text-[10px] text-amber-700">Hủy đăng ký</div>
                <div className="font-bold text-base text-amber-800">{report.campaign.unsubscribeCount}</div>
              </div>
            </div>
            {report.topLinks.length > 0 && (
              <div className="space-y-1.5">
                <div className="font-bold text-slate-800">Liên kết được bấm nhiều nhất</div>
                {report.topLinks.map((l) => (
                  <div key={l.url} className="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="font-mono text-[11px] truncate">{l.url}</span>
                    <span className="font-bold text-indigo-700 shrink-0">{l.clicks} click</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

