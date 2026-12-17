import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlignCenter,
  AlignLeft,
  BarChart3,
  Bold,
  CheckCircle2,
  Code2,
  Copy,
  Eye,
  Image as ImageIcon,
  Italic,
  LayoutTemplate,
  Link2,
  Loader2,
  Mail,
  Monitor,
  Pause,
  Plus,
  Save,
  Send,
  Smartphone,
  Sparkles,
  Trash2,
  Underline,
  Upload,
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
  MarketingTemplate,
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

const TEMPLATE_CATEGORY_LABEL: Record<MarketingTemplate['category'], string> = {
  admission: 'Tuyển sinh & Khai giảng',
  promo: 'Ưu đãi & Khóa học',
  event: 'Hội thảo & Workshop',
  referral: 'Giới thiệu học viên',
  custom: 'Mẫu tự tạo'
};

const BUILTIN_IMAGES = [
  { label: 'Banner đầu thư (MSB x TWings)', path: '{{site_url}}/images/email-marketing/header-tuyen-sinh-msb.jpg' },
  { label: 'Banner chân thư (Liên hệ TWings)', path: '{{site_url}}/images/email-marketing/footer-twings-contact.jpg' },
  { label: 'Nút ĐĂNG KÝ NGAY!', path: '{{site_url}}/images/email-marketing/btn-dang-ky-ngay.jpg' },
  { label: 'Nút GIỚI THIỆU NGAY!', path: '{{site_url}}/images/email-marketing/btn-gioi-thieu-ngay.jpg' }
];

const MAX_HTML_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB

const readHtmlFile = async (file: File): Promise<{ html: string; title: string; baseName: string }> => {
  if (file.size > MAX_HTML_IMPORT_BYTES) {
    throw new Error('File HTML vượt quá giới hạn 2 MB.');
  }
  const html = await file.text();
  if (!html.trim()) {
    throw new Error('File HTML trống.');
  }
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
  const baseName = file.name.replace(/\.(html?|HTML?)$/, '').trim() || 'Mẫu HTML import';
  return { html, title, baseName };
};

const VisualEmailEditor: React.FC<{
  html: string;
  onChange: (nextHtml: string) => void;
  disabled?: boolean;
  onNotify?: (tone: 'ok' | 'error', text: string) => void;
}> = ({ html, onChange, disabled, onNotify }) => {
  const [mode, setMode] = useState<'visual' | 'html'>('visual');
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const htmlFileInputRef = useRef<HTMLInputElement | null>(null);
  const lastHtmlRef = useRef<string>('');

  const serializeIframe = useCallback(
    (doc: Document) => {
      const isFull = /<html\b/i.test(html);
      let raw: string;
      if (isFull) {
        const clone = doc.documentElement.cloneNode(true) as HTMLElement;
        const bodyEl = clone.querySelector('body');
        if (bodyEl) {
          bodyEl.removeAttribute('contenteditable');
          if (bodyEl.style.outline === 'none') bodyEl.style.removeProperty('outline');
        }
        raw = `<!doctype html>\n${clone.outerHTML}`;
      } else {
        raw = doc.body.innerHTML;
      }
      return raw.split(window.location.origin).join('{{site_url}}');
    },
    [html]
  );

  const syncFromIframe = useCallback(() => {
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    const out = serializeIframe(doc);
    lastHtmlRef.current = out;
    onChange(out);
  }, [serializeIframe, onChange]);

  useEffect(() => {
    if (mode !== 'visual') return;
    const iframe = iframeRef.current;
    if (!iframe) return;
    if (lastHtmlRef.current === html && iframe.contentDocument?.body?.innerHTML) return;
    const doc = iframe.contentDocument;
    if (!doc) return;
    const previewReady = html.replace(/\{\{\s*site_url\s*\}\}/g, window.location.origin);
    doc.open();
    doc.write(previewReady || '<p></p>');
    doc.close();
    if (doc.body) {
      doc.body.contentEditable = disabled ? 'false' : 'true';
      doc.body.style.outline = 'none';
      const handler = () => {
        const normalized = serializeIframe(doc);
        lastHtmlRef.current = normalized;
        onChange(normalized);
      };
      doc.body.addEventListener('input', handler);
      return () => doc.body?.removeEventListener('input', handler);
    }
  }, [mode, html, disabled, onChange, serializeIframe]);

  const exec = (cmd: string, value?: string) => {
    if (disabled || mode !== 'visual') return;
    const doc = iframeRef.current?.contentDocument;
    if (!doc) return;
    doc.body.focus();
    doc.execCommand(cmd, false, value);
    syncFromIframe();
  };

  const insertImage = (src: string, alt: string) => {
    if (disabled) return;
    const snippet = `<p style="text-align:center;"><img src="${src}" alt="${alt}" style="max-width:100%;height:auto;border:0;"></p>`;
    if (mode === 'html') {
      onChange(`${html}\n${snippet}`);
      return;
    }
    const resolved = src.replace(/\{\{\s*site_url\s*\}\}/g, window.location.origin);
    exec('insertHTML', `<p style="text-align:center;"><img src="${resolved}" alt="${alt}" style="max-width:100%;height:auto;border:0;"></p>`);
  };

  const insertMergeTag = (tag: string) => {
    if (disabled) return;
    if (mode === 'html') {
      onChange(`${html} ${tag}`);
    } else {
      exec('insertText', tag);
    }
  };

  const handleImportHtmlIntoEditor = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || disabled) return;
    try {
      const { html: imported } = await readHtmlFile(file);
      if (html.trim() && !window.confirm(`Thay thế nội dung hiện tại bằng file “${file.name}”?`)) {
        return;
      }
      lastHtmlRef.current = '';
      onChange(imported);
      onNotify?.('ok', `Đã nạp nội dung từ file “${file.name}”.`);
    } catch (err) {
      onNotify?.('error', err instanceof Error ? err.message : 'Không đọc được file HTML.');
    }
  };

  return (
    <div className="border border-slate-300 rounded-2xl overflow-hidden bg-white">
      <div className="bg-slate-50 border-b border-slate-200 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMode('visual')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
              mode === 'visual' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Sparkles className="w-3 h-3" /> Trực quan (Mailchimp)
          </button>
          <button
            type="button"
            onClick={() => setMode('html')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
              mode === 'html' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Code2 className="w-3 h-3" /> Mã HTML
          </button>
          {!disabled && (
            <>
              <input
                ref={htmlFileInputRef}
                type="file"
                accept=".html,.htm,text/html"
                onChange={handleImportHtmlIntoEditor}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => htmlFileInputRef.current?.click()}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 text-indigo-700 bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 cursor-pointer"
                title="Nạp nội dung từ file .html / .htm trên máy tính"
              >
                <Upload className="w-3 h-3" /> Import .html
              </button>
            </>
          )}
        </div>

        {!disabled && mode === 'visual' && (
          <div className="flex items-center gap-1">
            <button type="button" title="Đậm" onClick={() => exec('bold')} className="p-1.5 rounded hover:bg-slate-200 cursor-pointer"><Bold className="w-3.5 h-3.5" /></button>
            <button type="button" title="Nghiêng" onClick={() => exec('italic')} className="p-1.5 rounded hover:bg-slate-200 cursor-pointer"><Italic className="w-3.5 h-3.5" /></button>
            <button type="button" title="Gạch chân" onClick={() => exec('underline')} className="p-1.5 rounded hover:bg-slate-200 cursor-pointer"><Underline className="w-3.5 h-3.5" /></button>
            <button type="button" title="Căn trái" onClick={() => exec('justifyLeft')} className="p-1.5 rounded hover:bg-slate-200 cursor-pointer"><AlignLeft className="w-3.5 h-3.5" /></button>
            <button type="button" title="Căn giữa" onClick={() => exec('justifyCenter')} className="p-1.5 rounded hover:bg-slate-200 cursor-pointer"><AlignCenter className="w-3.5 h-3.5" /></button>
            <button
              type="button"
              title="Chèn liên kết"
              onClick={() => {
                const url = window.prompt('Nhập đường dẫn (https://...):', 'https://twings.edu.vn/khoa-hoc');
                if (url) exec('createLink', url);
              }}
              className="p-1.5 rounded hover:bg-slate-200 cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="Chèn ảnh từ URL"
              onClick={() => {
                const url = window.prompt('Nhập URL hình ảnh (https://...):');
                if (url) insertImage(url, 'TWings Academy');
              }}
              className="p-1.5 rounded hover:bg-slate-200 cursor-pointer"
            >
              <ImageIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {!disabled && (
        <div className="bg-slate-50/70 border-b border-slate-200 px-3 py-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
          <span className="font-bold text-slate-500">Chèn biến:</span>
          {['{{first_name}}', '{{full_name}}', '{{area}}', '{{courses}}'].map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => insertMergeTag(tag)}
              className="px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-slate-700 hover:bg-indigo-50 cursor-pointer"
            >
              {tag}
            </button>
          ))}
          <span className="font-bold text-slate-500 ml-2">Ảnh sẵn có:</span>
          {BUILTIN_IMAGES.map((img) => (
            <button
              key={img.path}
              type="button"
              onClick={() => insertImage(img.path, img.label)}
              className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-indigo-700 hover:bg-indigo-50 cursor-pointer"
            >
              + {img.label}
            </button>
          ))}
        </div>
      )}

      {mode === 'visual' ? (
        <iframe
          ref={iframeRef}
          title="Trình biên tập email trực quan"
          className="w-full h-[540px] bg-slate-100 border-0"
        />
      ) : (
        <textarea
          rows={20}
          disabled={disabled}
          value={html}
          onChange={(e) => onChange(e.target.value)}
          className="w-full p-3 font-mono text-xs border-0 focus:outline-none disabled:bg-slate-100"
        />
      )}
    </div>
  );
};

export const EmailCampaignsPage: React.FC<{ courses: Course[] }> = ({ courses }) => {
  const canEdit = useStaffCan('marketing.campaign_edit');
  const canSend = useStaffCan('marketing.campaign_send');

  const [subTab, setSubTab] = useState<'campaigns' | 'templates'>('campaigns');
  const [campaigns, setCampaigns] = useState<EmailCampaign[]>([]);
  const [templates, setTemplates] = useState<MarketingTemplate[]>([]);
  const [lists, setLists] = useState<AudienceList[]>([]);
  const [tags, setTags] = useState<ContactTag[]>([]);
  const [loading, setLoading] = useState(true);

  const [active, setActive] = useState<EmailCampaign | null>(null);
  const [activeTemplate, setActiveTemplate] = useState<MarketingTemplate | null>(null);
  const [saving, setSaving] = useState(false);

  const [previewHtml, setPreviewHtml] = useState('');
  const [previewSubject, setPreviewSubject] = useState('');
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [testEmail, setTestEmail] = useState('');
  const [testing, setTesting] = useState(false);
  const [sending, setSending] = useState(false);
  const [report, setReport] = useState<CampaignReport | null>(null);
  const newTemplateHtmlInputRef = useRef<HTMLInputElement | null>(null);

  const [toast, setToast] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const notify = (tone: 'ok' | 'error', text: string) => {
    setToast({ tone, text });
    setTimeout(() => setToast(null), 4500);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, tplRes, lRes, tRes] = await Promise.all([
        marketingApi.listCampaigns(),
        marketingApi.listTemplates(),
        marketingApi.listAudienceLists(),
        marketingApi.listTags()
      ]);
      setCampaigns(cRes.results);
      setTemplates(tplRes);
      setLists(lRes);
      setTags(tRes);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không tải được dữ liệu Email Marketing');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateFromTemplate = async (tpl?: MarketingTemplate) => {
    try {
      const created = tpl
        ? await marketingApi.createCampaignFromTemplate(tpl.id)
        : await marketingApi.createCampaign({
            name: `Chiến dịch khóa học ${new Date().toLocaleDateString('vi-VN')}`,
            subject: 'Mở đăng ký khóa học thực chiến Ngân hàng | TWings Academy',
            previewText: 'Ưu đãi học phí & lịch khai giảng mới nhất',
            htmlBody: templates[0]?.htmlBody || '<p>Chào {{first_name}},</p>{{courses}}',
            brand: 'twings',
            excludeEnrolledFeatured: true
          });
      await loadAll();
      setSubTab('campaigns');
      setActiveTemplate(null);
      setActive(created);
      setPreviewHtml('');
      notify('ok', `Đã tạo chiến dịch nháp “${created.name}”.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không tạo được chiến dịch');
    }
  };

  const handleSaveCampaign = async () => {
    if (!active) return;
    setSaving(true);
    try {
      const updated = await marketingApi.updateCampaign(active.id, {
        name: active.name,
        template: active.template,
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

  const handlePreviewCampaign = async () => {
    if (!active) return;
    try {
      if (canEdit && ['draft', 'scheduled', 'paused'].includes(active.status)) {
        await handleSaveCampaign();
      }
      const res = await marketingApi.previewCampaign(active.id);
      setPreviewSubject(res.subject);
      setPreviewHtml(res.html);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không xem trước được');
    }
  };

  const handleSaveTemplate = async () => {
    if (!activeTemplate) return;
    setSaving(true);
    try {
      const updated = await marketingApi.updateTemplate(activeTemplate.id, {
        name: activeTemplate.name,
        category: activeTemplate.category,
        description: activeTemplate.description,
        subject: activeTemplate.subject,
        previewText: activeTemplate.previewText,
        htmlBody: activeTemplate.htmlBody,
        brand: activeTemplate.brand
      });
      setActiveTemplate(updated);
      await loadAll();
      const prev = await marketingApi.previewTemplate(updated.id);
      setPreviewSubject(prev.subject);
      setPreviewHtml(prev.html);
      notify('ok', 'Đã lưu mẫu email.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không lưu được mẫu email');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateTemplate = async () => {
    try {
      const created = await marketingApi.createTemplate({
        name: `Mẫu Email mới ${new Date().toLocaleDateString('vi-VN')}`,
        category: 'custom',
        description: 'Mẫu email marketing tự biên tập',
        subject: 'Thông tin khóa học mới từ TWings Academy',
        previewText: '',
        htmlBody: templates[0]?.htmlBody || '<p>Chào {{first_name}},</p>{{courses}}',
        brand: 'twings'
      });
      await loadAll();
      setActiveTemplate(created);
      setPreviewHtml('');
      notify('ok', 'Đã tạo mẫu email mới.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không tạo được mẫu mới');
    }
  };

  const handleImportTemplateHtmlFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const { html: importedHtml, title, baseName } = await readHtmlFile(file);
      const created = await marketingApi.createTemplate({
        name: baseName.slice(0, 180),
        category: 'custom',
        description: `Import từ file ${file.name}`,
        subject: (title || baseName || 'Thông tin khóa học mới từ TWings Academy').slice(0, 280),
        previewText: '',
        htmlBody: importedHtml,
        brand: 'twings'
      });
      await loadAll();
      setSubTab('templates');
      setActive(null);
      setActiveTemplate(created);
      setPreviewHtml('');
      notify('ok', `Đã import file “${file.name}” thành mẫu email mới.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Không import được file HTML');
    }
  };

  const handleTestSend = async () => {
    if (!active || !testEmail.trim()) return;
    setTesting(true);
    try {
      if (canEdit && ['draft', 'scheduled', 'paused'].includes(active.status)) {
        await marketingApi.updateCampaign(active.id, {
          name: active.name,
          template: active.template,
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
      }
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
        `Gửi chiến dịch “${active.name}” tới khoảng ${active.estimatedRecipients} người nhận hợp lệ? (Tự động loại người đã hủy đăng ký và gắn link Unsubscribe 1-click.)`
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
      {/* Header */}
      <div className="bg-white p-5 rounded-3xl border border-slate-200 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <Mail className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Chiến dịch Email Marketing &amp; Thư viện Mẫu</h2>
            <p className="text-xs text-slate-500">
              Biên tập trực quan như Mailchimp, chọn mẫu sẵn có (MSB Khóa 09, Catalog khóa học, Giới thiệu học viên…), gửi hàng loạt và theo dõi click/UTM.
            </p>
          </div>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2">
            {subTab === 'templates' ? (
              <>
                <input
                  ref={newTemplateHtmlInputRef}
                  type="file"
                  accept=".html,.htm,text/html"
                  onChange={handleImportTemplateHtmlFile}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => newTemplateHtmlInputRef.current?.click()}
                  className="px-4 py-2 rounded-xl border border-indigo-300 bg-indigo-50 text-indigo-700 text-xs font-bold flex items-center gap-1.5 hover:bg-indigo-100 cursor-pointer"
                >
                  <Upload className="w-4 h-4" /> Import file HTML
                </button>
                <button
                  type="button"
                  onClick={handleCreateTemplate}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-indigo-700 cursor-pointer"
                >
                  <Plus className="w-4 h-4" /> Tạo mẫu mới
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => handleCreateFromTemplate(templates[0])}
                className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-indigo-700 cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Tạo chiến dịch mới
              </button>
            )}
          </div>
        )}
      </div>

      {/* Sub-tabs */}
      <div className="bg-white p-2 rounded-2xl border border-slate-200 shadow-2xs flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            setSubTab('campaigns');
            setActiveTemplate(null);
          }}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
            subTab === 'campaigns' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Send className="w-3.5 h-3.5" /> Chiến dịch Email ({campaigns.length})
        </button>
        <button
          type="button"
          onClick={() => {
            setSubTab('templates');
            setActive(null);
          }}
          className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
            subTab === 'templates' ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'
          }`}
        >
          <LayoutTemplate className="w-3.5 h-3.5" /> Thư viện mẫu Email ({templates.length})
        </button>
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

      {/* ==================== TAB 2: TEMPLATES ==================== */}
      {subTab === 'templates' ? (
        activeTemplate ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  setActiveTemplate(null);
                  setPreviewHtml('');
                }}
                className="text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                ← Quay lại Thư viện mẫu
              </button>
              <div className="flex gap-2">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => handleCreateFromTemplate(activeTemplate)}
                    className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 hover:bg-emerald-700 cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" /> Dùng mẫu này tạo chiến dịch
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              <div className="xl:col-span-7 bg-white rounded-3xl border border-slate-200 p-5 space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Tên mẫu</label>
                    <input
                      disabled={!canEdit}
                      value={activeTemplate.name}
                      onChange={(e) => setActiveTemplate({ ...activeTemplate, name: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Phân loại</label>
                    <select
                      disabled={!canEdit}
                      value={activeTemplate.category}
                      onChange={(e) =>
                        setActiveTemplate({
                          ...activeTemplate,
                          category: e.target.value as MarketingTemplate['category']
                        })
                      }
                      className="w-full p-2.5 border border-slate-300 rounded-xl bg-white"
                    >
                      {Object.entries(TEMPLATE_CATEGORY_LABEL).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="font-bold text-slate-700 block mb-1">Tiêu đề email mặc định (Subject)</label>
                    <input
                      disabled={!canEdit}
                      value={activeTemplate.subject}
                      onChange={(e) => setActiveTemplate({ ...activeTemplate, subject: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="font-bold text-slate-700 block mb-1">Mô tả ngắn</label>
                    <input
                      disabled={!canEdit}
                      value={activeTemplate.description}
                      onChange={(e) => setActiveTemplate({ ...activeTemplate, description: e.target.value })}
                      className="w-full p-2.5 border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>

                <VisualEmailEditor
                  html={activeTemplate.htmlBody}
                  onChange={(htmlBody) => {
                    setActiveTemplate({ ...activeTemplate, htmlBody });
                    setPreviewHtml('');
                  }}
                  disabled={!canEdit}
                  onNotify={notify}
                />

                {canEdit && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSaveTemplate}
                      className="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" /> {saving ? 'Đang lưu…' : 'Lưu mẫu email'}
                    </button>
                  </div>
                )}
              </div>

              <div className="xl:col-span-5 bg-white rounded-3xl border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900">Xem trước mẫu</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('desktop')}
                      className={`p-1.5 rounded-lg cursor-pointer ${previewDevice === 'desktop' ? 'bg-indigo-100 text-indigo-700' : 'text-slate-400'}`}
                    >
                      <Monitor className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('mobile')}
                      className={`p-1.5 rounded-lg cursor-pointer ${previewDevice === 'mobile' ? 'bg-indigo-100 text-indigo-700' : 'text-slate-400'}`}
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className={previewDevice === 'mobile' ? 'max-w-[375px] mx-auto' : ''}>
                  <SandboxedHtmlPreview
                    html={
                      previewHtml ||
                      activeTemplate.htmlBody.replace(/\{\{\s*site_url\s*\}\}/g, window.location.origin)
                    }
                    className="w-full h-[640px] border border-slate-200 rounded-2xl"
                  />
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {templates.map((tpl) => (
              <div key={tpl.id} className="bg-white rounded-3xl border border-slate-200 p-5 flex flex-col justify-between gap-4 shadow-2xs">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 text-[10px] font-bold">
                      {TEMPLATE_CATEGORY_LABEL[tpl.category]}
                    </span>
                    {tpl.isBuiltin && (
                      <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                        Mẫu chuẩn
                      </span>
                    )}
                  </div>
                  <h3 className="font-bold text-sm text-slate-900">{tpl.name}</h3>
                  <p className="text-xs text-slate-500">{tpl.description || tpl.subject}</p>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 text-xs">
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        setActiveTemplate(tpl);
                        try {
                          const p = await marketingApi.previewTemplate(tpl.id);
                          setPreviewSubject(p.subject);
                          setPreviewHtml(p.html);
                        } catch {
                          setPreviewHtml('');
                        }
                      }}
                      className="px-3 py-1.5 rounded-xl border border-slate-300 text-slate-700 font-bold hover:bg-slate-50 cursor-pointer"
                    >
                      Biên tập mẫu
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={async () => {
                          await marketingApi.duplicateTemplate(tpl.id);
                          await loadAll();
                          notify('ok', 'Đã nhân bản mẫu email.');
                        }}
                        className="p-1.5 rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-100 cursor-pointer"
                        title="Nhân bản mẫu"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {canEdit && !tpl.isBuiltin && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!window.confirm(`Xóa mẫu “${tpl.name}”?`)) return;
                          await marketingApi.deleteTemplate(tpl.id);
                          loadAll();
                        }}
                        className="p-1.5 rounded-xl border border-slate-200 text-slate-400 hover:text-red-600 cursor-pointer"
                        title="Xóa mẫu"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => handleCreateFromTemplate(tpl)}
                      className="px-3 py-1.5 rounded-xl bg-indigo-600 text-white font-bold hover:bg-indigo-700 cursor-pointer"
                    >
                      Dùng tạo chiến dịch →
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      ) : active ? (
        /* ==================== TAB 1: CAMPAIGN EDITOR ==================== */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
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
            <div className="flex items-center gap-2">
              {isEditable && templates.length > 0 && (
                <select
                  defaultValue=""
                  onChange={(e) => {
                    const tpl = templates.find((t) => t.id === e.target.value);
                    if (!tpl) return;
                    if (!window.confirm(`Áp dụng mẫu “${tpl.name}” sẽ thay thế nội dung hiện tại. Tiếp tục?`)) {
                      e.target.value = '';
                      return;
                    }
                    setActive({
                      ...active,
                      template: tpl.id,
                      subject: tpl.subject || active.subject,
                      previewText: tpl.previewText || active.previewText,
                      htmlBody: tpl.htmlBody
                    });
                    e.target.value = '';
                  }}
                  className="px-3 py-1.5 border border-indigo-200 rounded-xl text-xs bg-indigo-50 text-indigo-800 font-bold"
                >
                  <option value="">Đổi sang mẫu có sẵn…</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>{t.name}</option>
                  ))}
                </select>
              )}
              <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold ${STATUS_BADGE[active.status].cls}`}>
                {STATUS_BADGE[active.status].label}
              </span>
            </div>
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
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                            picked ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {l.name} ({l.subscribedCount})
                        </button>
                      );
                    })}
                    {!lists.length && (
                      <span className="text-[11px] text-amber-700">
                        Chưa có danh sách nào — hãy vào mục <strong>Kho data tiềm năng</strong> để import Excel/CSV trước.
                      </span>
                    )}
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
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                              picked ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-700 border-slate-200'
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
                <div className="font-bold text-slate-900">
                  2. Khóa học quảng bá (tự chèn thẻ khóa học vào <code>{'{{courses}}'}</code> nếu dùng)
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                  {courses.filter((c) => c.status === 'published').map((c) => {
                    const picked = active.featuredCourseIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        disabled={!isEditable}
                        onClick={() => setActive({ ...active, featuredCourseIds: toggleId(active.featuredCourseIds, c.id) })}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                          picked ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-slate-50 text-slate-700 border-slate-200'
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
                  Tự động loại trừ học viên đã đóng phí các khóa học đã chọn
                </label>
              </div>

              {/* Visual + HTML Editor */}
              <div className="border-t border-slate-100 pt-4 space-y-2">
                <div className="font-bold text-slate-900">3. Biên tập nội dung email (Trực quan / HTML)</div>
                <VisualEmailEditor
                  html={active.htmlBody}
                  onChange={(htmlBody) => {
                    setActive({ ...active, htmlBody });
                    setPreviewHtml('');
                  }}
                  disabled={!isEditable}
                  onNotify={notify}
                />
              </div>

              {/* Anti-Spam Pre-send Checklist */}
              {(() => {
                const subj = (active.subject || '').trim();
                const plainLen = (active.htmlBody || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().length;
                const checks = [
                  {
                    ok: subj.length >= 10 && subj.length <= 95 && subj !== subj.toUpperCase(),
                    label: 'Tiêu đề tự nhiên (10–95 ký tự, không viết HOA toàn bộ)'
                  },
                  {
                    ok: Boolean((active.previewText || '').trim()),
                    label: 'Có dòng tóm tắt (Preview text) hiển thị trên hộp thư'
                  },
                  {
                    ok: active.estimatedRecipients > 0,
                    label: `Đã chọn đối tượng nhận hợp lệ (${active.estimatedRecipients} người)`
                  },
                  {
                    ok: plainLen >= 80,
                    label: 'Đủ nội dung chữ (tỷ lệ chữ/ảnh tốt, tự kèm bản text/plain & link Hủy đăng ký 1-click)'
                  }
                ];
                return (
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-1.5">
                    <div className="font-bold text-[11px] text-slate-700 uppercase tracking-wider">
                      Kiểm tra chống Spam trước khi gửi
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                      {checks.map((c) => (
                        <div key={c.label} className={`flex items-start gap-1.5 ${c.ok ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {c.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
                          <span>{c.label}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <div className="flex flex-wrap gap-2">
                  {isEditable && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSaveCampaign}
                      className="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" /> {saving ? 'Đang lưu…' : 'Lưu bản nháp'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handlePreviewCampaign}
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
                      <Send className="w-3.5 h-3.5" />{' '}
                      {sending ? 'Đang gửi…' : active.status === 'paused' ? 'Tiếp tục gửi' : 'Gửi chiến dịch ngay'}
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
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900 truncate">
                    Xem trước {previewSubject && <span className="font-normal text-slate-500">· {previewSubject}</span>}
                  </span>
                  <div className="flex gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('desktop')}
                      className={`p-1.5 rounded-lg cursor-pointer ${previewDevice === 'desktop' ? 'bg-indigo-100 text-indigo-700' : 'text-slate-400'}`}
                    >
                      <Monitor className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewDevice('mobile')}
                      className={`p-1.5 rounded-lg cursor-pointer ${previewDevice === 'mobile' ? 'bg-indigo-100 text-indigo-700' : 'text-slate-400'}`}
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className={previewDevice === 'mobile' ? 'max-w-[375px] mx-auto' : ''}>
                  <SandboxedHtmlPreview
                    html={
                      previewHtml ||
                      active.htmlBody.replace(/\{\{\s*site_url\s*\}\}/g, window.location.origin)
                    }
                    className="w-full h-[640px] border border-slate-200 rounded-2xl"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* ==================== TAB 1: CAMPAIGN LIST ==================== */
        <div className="bg-white rounded-3xl border border-slate-200 p-5">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" /> Đang tải chiến dịch…
            </div>
          ) : !campaigns.length ? (
            <div className="py-12 text-center text-xs text-slate-500">
              Chưa có chiến dịch Email Marketing nào. Bấm <strong>Tạo chiến dịch mới</strong> hoặc chọn từ <strong>Thư viện mẫu Email</strong>.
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
                            Biên tập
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
