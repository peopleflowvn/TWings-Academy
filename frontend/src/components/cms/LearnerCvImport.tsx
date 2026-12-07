/**
 * CV of a learner (/app/sales/learners?id=…): upload a CV (PDF, Word, Excel – the bank application form
 * included), the server keeps it privately and reads it; staff review what it says field by field and
 * keep what is right. What has no field of its own (schooling, jobs, family…) is shown from the last read.
 */
import React, { useRef, useState } from 'react';
import {
  Award,
  Briefcase,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  FileUp,
  GraduationCap,
  Loader2,
  MapPin,
  Phone,
  RefreshCw,
  Sparkles,
  Square,
  Target,
  Users,
  X
} from 'lucide-react';
import { API_ROOT, apiFetch, api, ApiError } from '../../lib/api';

/** The learner fields a CV can fill, in the order they are reviewed. */
export const CV_FIELDS: { key: string; label: string; long?: boolean }[] = [
  { key: 'fullName', label: 'Họ và tên' },
  { key: 'phone', label: 'Số điện thoại' },
  { key: 'email', label: 'Email' },
  { key: 'birthDate', label: 'Ngày sinh' },
  { key: 'gender', label: 'Giới tính' },
  { key: 'birthPlace', label: 'Nơi sinh' },
  { key: 'maritalStatus', label: 'Tình trạng hôn nhân' },
  { key: 'citizenId', label: 'Số CCCD' },
  { key: 'issuedDate', label: 'Ngày cấp CCCD' },
  { key: 'issuedPlace', label: 'Nơi cấp CCCD' },
  { key: 'area', label: 'Khu vực (tỉnh/thành)' },
  { key: 'currentResidence', label: 'Nơi ở hiện tại' },
  { key: 'permanentAddress', label: 'Địa chỉ thường trú' },
  { key: 'educationLevel', label: 'Trình độ' },
  { key: 'university', label: 'Trường' },
  { key: 'major', label: 'Ngành học' },
  { key: 'graduationYear', label: 'Năm tốt nghiệp' },
  { key: 'contactPersonName', label: 'Người liên hệ khi cần' },
  { key: 'contactPersonPhone', label: 'SĐT người liên hệ' },
  { key: 'contactRelation', label: 'Quan hệ' },
  { key: 'desiredPosition', label: 'Vị trí ứng tuyển' },
  { key: 'desiredLocation', label: 'Nơi làm việc mong muốn' },
  { key: 'expectedSalary', label: 'Thu nhập mong muốn' },
  { key: 'workExperience', label: 'Kinh nghiệm làm việc', long: true },
  { key: 'certificates', label: 'Chứng chỉ', long: true }
];
// Changing these reaches every registration of the person (and the account they sign in with).
const CONTACT = ['fullName', 'phone', 'email'];

type Row = Record<string, string>;
export interface CvDetails {
  format?: string;
  heightWeight?: string;
  sourceChannel?: string;
  education?: Row[];
  certificates?: Row[];
  achievements?: Row[];
  jobs?: Row[];
  family?: Row[];
  skills?: string[];
  objective?: string[];
}
interface CvResult {
  format: string;
  fields: Record<string, string>;
  details: CvDetails;
  warning?: string;
}

const same = (a: string, b: string) => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();
/** dd/mm/yyyy and yyyy-mm-dd compare as the same day. */
const comparable = (key: string, value: string) => {
  if (!['birthDate', 'issuedDate'].includes(key)) return value || '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : value || '';
};

export const LearnerCvBox: React.FC<{
  learnerId: string;
  hasCv: boolean;
  canEdit: boolean;
  /** The learner as saved (API field names). */
  current: Record<string, unknown>;
  details: CvDetails;
  onSaved: () => Promise<void> | void;
}> = ({ learnerId, hasCv, canEdit, current, details, onSaved }) => {
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<CvResult | null>(null);

  const read = async (file?: File) => {
    setReading(true);
    setError('');
    try {
      const body = new FormData();
      if (file) body.append('file', file);
      const res = await apiFetch<CvResult>(`/staff/learners/${learnerId}/cv/`, { method: 'POST', body });
      setResult(res);
      if (file) await onSaved(); // the CV is kept: the page shows it
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'Không đọc được CV.');
    } finally {
      setReading(false);
      if (input.current) input.current.value = '';
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!canEdit || reading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) read(file);
  };

  return (
    <div
      onDragOver={(e) => {
        if (!canEdit) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={`bg-white border rounded-2xl overflow-hidden shadow-2xs text-xs transition-all ${
        dragging ? 'border-[#0073C1] ring-4 ring-blue-100 bg-blue-50/20' : 'border-slate-200/90'
      }`}
    >
      {/* CV Header Bar */}
      <div className="p-5 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-50 to-blue-50 border border-blue-100 text-[#0073C1] flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-sm text-slate-900">CV & Dữ liệu trích xuất</h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                  hasCv
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-500 border-slate-200'
                }`}
              >
                {hasCv ? 'Đã có CV' : 'Chưa có CV'}
              </span>
              {details.format && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                  {details.format}
                </span>
              )}
            </div>
            <p className="text-slate-500 mt-0.5 leading-relaxed">
              Kéo thả hoặc tải lên PDF, Word (.docx), Excel (.xlsx) — kể cả mẫu thông tin ứng viên ngân hàng. Hệ thống tự động đọc để bạn duyệt trước khi lưu.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {hasCv && (
            <a
              href={`${API_ROOT}/staff/learners/${learnerId}/cv/`}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold inline-flex items-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-[#0073C1]" /> Tải CV
            </a>
          )}
          {hasCv && canEdit && (
            <button
              type="button"
              disabled={reading}
              onClick={() => read()}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reading ? 'animate-spin' : ''}`} /> Đọc lại CV
            </button>
          )}
          {canEdit && (
            <>
              <input
                ref={input}
                type="file"
                accept=".pdf,.docx,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && read(e.target.files[0])}
              />
              <button
                type="button"
                disabled={reading}
                onClick={() => input.current?.click()}
                className="px-3.5 py-2 rounded-xl bg-[#0073C1] hover:bg-[#005fa3] text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs transition-colors"
              >
                {reading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />}{' '}
                {reading ? 'Đang đọc CV…' : hasCv ? 'Thay CV' : 'Tải lên CV'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Empty Dropzone when no CV yet */}
      {!hasCv && canEdit && (
        <div className="px-5 pb-5">
          <button
            type="button"
            disabled={reading}
            onClick={() => input.current?.click()}
            className="w-full py-5 px-4 rounded-xl border-2 border-dashed border-slate-200 hover:border-[#0073C1] hover:bg-blue-50/30 transition-all flex flex-col items-center justify-center gap-1.5 text-slate-500 cursor-pointer"
          >
            <FileUp className="w-5 h-5 text-[#0073C1]" />
            <span className="font-bold text-slate-700">Kéo thả tệp CV vào đây hoặc nhấn để chọn tệp</span>
            <span className="text-[11px] text-slate-400">Hỗ trợ .pdf, .docx, .xlsx · Tự động gợi ý điền thông tin hồ sơ</span>
          </button>
        </div>
      )}

      {error && (
        <div className="mx-5 mb-4 text-red-700 font-semibold bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
          {error}
        </div>
      )}

      <CvDetailsView details={details} />

      {result && (
        <CvReview
          learnerId={learnerId}
          result={result}
          current={current}
          onClose={() => setResult(null)}
          onSaved={async () => {
            setResult(null);
            await onSaved();
          }}
        />
      )}
    </div>
  );
};

const CvReview: React.FC<{
  learnerId: string;
  result: CvResult;
  current: Record<string, unknown>;
  onClose: () => void;
  onSaved: () => Promise<void>;
}> = ({ learnerId, result, current, onClose, onSaved }) => {
  const rows = CV_FIELDS.filter((f) => result.fields[f.key]);
  const now = (key: string) => comparable(key, String(current[key] ?? ''));
  // Ticked: what the learner has no value for (or the same); a different value is the staff's choice.
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(rows.map((f) => [f.key, result.fields[f.key]])));
  const [picked, setPicked] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(rows.map((f) => [f.key, !now(f.key) || (!CONTACT.includes(f.key) && same(now(f.key), result.fields[f.key]))]))
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const chosen = rows.filter((f) => picked[f.key] && !same(now(f.key), values[f.key] || ''));

  const save = async () => {
    if (!chosen.length) return onClose();
    setSaving(true);
    setError('');
    try {
      await api.patch(`/staff/learners/${learnerId}/`, Object.fromEntries(chosen.map((f) => [f.key, values[f.key]])));
      await onSaved();
    } catch (e) {
      setError(e instanceof ApiError || e instanceof Error ? e.message : 'Không lưu được.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4" onClick={onClose}>
      <div className="w-full sm:max-w-4xl max-h-[92vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col text-xs" onClick={(e) => e.stopPropagation()}>
        <div className="p-5 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-black text-slate-900">Thông tin đọc được từ CV</h3>
            <p className="text-slate-500 mt-0.5">
              {result.details.format || 'CV'} · {rows.length} trường. Đánh dấu trường muốn lưu, sửa lại nếu cần. Trường đang có giá trị khác được để trống dấu – chỉ ghi đè khi bạn chọn.
            </p>
            {result.warning && <p className="text-amber-700 font-bold mt-1">{result.warning}</p>}
          </div>
          <button type="button" onClick={onClose} className="p-1 cursor-pointer" aria-label="Đóng"><X className="w-4 h-4" /></button>
        </div>
        <div className="overflow-y-auto p-5 space-y-1.5">
          {rows.length === 0 && <p className="text-slate-500">Không đọc được trường nào từ tệp này. CV vẫn được lưu để tải về.</p>}
          {rows.map((f) => {
            const existing = now(f.key);
            const differs = existing && !same(existing, values[f.key] || '');
            return (
              <div key={f.key} className={`grid grid-cols-[24px_150px_1fr] sm:grid-cols-[24px_170px_1fr_1fr] gap-2 items-start p-2 rounded-xl ${picked[f.key] ? 'bg-blue-50/60' : ''}`}>
                <button type="button" onClick={() => setPicked({ ...picked, [f.key]: !picked[f.key] })} className="pt-1.5 cursor-pointer text-[#0073C1]" aria-label={`Lưu ${f.label}`}>
                  {picked[f.key] ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-400" />}
                </button>
                <div className="pt-1.5 font-bold text-slate-700">
                  {f.label}
                  {CONTACT.includes(f.key) && differs && <div className="font-normal text-amber-700">Đổi ở mọi đăng ký của học viên</div>}
                </div>
                {f.long ? (
                  <textarea rows={Math.min(6, (values[f.key] || '').split('\n').length + 1)} value={values[f.key] || ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} className="w-full p-2 border border-slate-200 rounded-lg" />
                ) : (
                  <input value={values[f.key] || ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} className="w-full p-2 border border-slate-200 rounded-lg" />
                )}
                <div className={`hidden sm:block pt-1.5 ${differs ? 'text-amber-800' : 'text-slate-400'}`}>
                  {existing ? <>Hiện tại: <span className="whitespace-pre-line">{existing}</span></> : 'Hiện chưa có'}
                </div>
              </div>
            );
          })}
        </div>
        <div className="p-4 border-t border-slate-100 flex items-center justify-between gap-3">
          <div className="flex gap-2">
            <button type="button" onClick={() => setPicked(Object.fromEntries(rows.map((f) => [f.key, true])))} className="px-2 py-1 rounded-lg border border-slate-200 font-bold cursor-pointer">Chọn tất cả</button>
            <button type="button" onClick={() => setPicked(Object.fromEntries(rows.map((f) => [f.key, false])))} className="px-2 py-1 rounded-lg border border-slate-200 font-bold cursor-pointer">Bỏ chọn</button>
          </div>
          <div className="flex items-center gap-3">
            {error && <span className="text-red-600 font-bold">{error}</span>}
            <button type="button" onClick={onClose} className="px-3 py-2 rounded-xl border border-slate-200 font-bold cursor-pointer">Để sau</button>
            <button type="button" disabled={saving || !chosen.length} onClick={save} className="px-4 py-2 rounded-xl bg-[#0073C1] text-white font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer">
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Lưu {chosen.length} trường vào hồ sơ
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const formatMonthYear = (m?: string, y?: string) => [m && `T${m}`, y].filter(Boolean).join('/');

/** What the last CV read gave beyond the learner's fields — rendered as a clean tabbed resume sheet. */
export const CvDetailsView: React.FC<{ details: CvDetails }> = ({ details }) => {
  const facts = [
    ['Chiều cao / cân nặng', details.heightWeight],
    ['Nguồn tin tuyển dụng', details.sourceChannel]
  ].filter(([, v]) => v) as [string, string][];

  const jobs = details.jobs || [];
  const education = details.education || [];
  const certificates = details.certificates || [];
  const achievements = details.achievements || [];
  const family = details.family || [];
  const skills = details.skills || [];
  const objective = details.objective || [];

  const hasOverview = facts.length > 0 || skills.length > 0 || objective.length > 0;
  const hasJobs = jobs.length > 0;
  const hasEdu = education.length > 0 || certificates.length > 0 || achievements.length > 0;
  const hasFamily = family.length > 0;

  type CvTab = 'overview' | 'jobs' | 'edu' | 'family';
  const tabs: { key: CvTab; label: string; count?: number; icon: React.ElementType }[] = [
    ...(hasOverview ? [{ key: 'overview' as const, label: 'Mục tiêu & Kỹ năng', count: skills.length || undefined, icon: Target }] : []),
    ...(hasJobs ? [{ key: 'jobs' as const, label: 'Kinh nghiệm', count: jobs.length, icon: Briefcase }] : []),
    ...(hasEdu
      ? [{ key: 'edu' as const, label: 'Đào tạo & Chứng chỉ', count: education.length + certificates.length + achievements.length, icon: GraduationCap }]
      : []),
    ...(hasFamily ? [{ key: 'family' as const, label: 'Gia đình', count: family.length, icon: Users }] : [])
  ];

  const [expanded, setExpanded] = useState(true);
  const [activeTab, setActiveTab] = useState<CvTab>(() => tabs[0]?.key || 'overview');

  if (!tabs.length) return null;

  const currentTab = tabs.some((t) => t.key === activeTab) ? activeTab : tabs[0].key;
  const summaryParts = [
    jobs.length ? `${jobs.length} kinh nghiệm` : '',
    education.length ? `${education.length} quá trình đào tạo` : '',
    certificates.length ? `${certificates.length} chứng chỉ` : '',
    skills.length ? `${skills.length} kỹ năng` : '',
    family.length ? `${family.length} người thân` : ''
  ].filter(Boolean);

  return (
    <div className="border-t border-slate-100 bg-slate-50/60">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-100/70 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-[#0073C1] shrink-0" />
          <span className="font-bold text-slate-800">Thông tin trích xuất thêm từ CV</span>
          {summaryParts.length > 0 && (
            <span className="text-[11px] text-slate-500 truncate hidden sm:inline">· {summaryParts.join(' · ')}</span>
          )}
        </div>
        <span className="text-slate-400 inline-flex items-center gap-1 text-[11px] font-semibold shrink-0">
          <span>{expanded ? 'Thu gọn' : 'Mở xem'}</span>
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {expanded && (
        <div className="px-5 pb-5 space-y-3.5">
          {/* Sub-tabs */}
          {tabs.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              {tabs.map((t) => {
                const Icon = t.icon;
                const active = currentTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setActiveTab(t.key)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                      active
                        ? 'bg-white text-[#0073C1] border border-blue-200 shadow-2xs'
                        : 'text-slate-600 hover:bg-white/70 border border-transparent'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                    {t.count !== undefined && (
                      <span className={`px-1.5 py-0.2 rounded-md text-[10px] ${active ? 'bg-blue-50 text-[#0073C1]' : 'bg-slate-200/70 text-slate-600'}`}>
                        {t.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* TAB: OVERVIEW & SKILLS */}
          {currentTab === 'overview' && (
            <div className="space-y-3">
              {facts.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {facts.map(([k, v]) => (
                    <div key={k} className="bg-white border border-slate-200/80 rounded-xl px-3 py-2 text-xs">
                      <span className="text-slate-500">{k}: </span>
                      <strong className="text-slate-800">{v}</strong>
                    </div>
                  ))}
                </div>
              )}

              {objective.length > 0 && (
                <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 space-y-1.5">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Target className="w-3.5 h-3.5 text-[#0073C1]" /> Mục tiêu nghề nghiệp
                  </div>
                  <ul className="space-y-1 text-slate-700 leading-relaxed list-disc pl-4">
                    {objective.map((x, i) => (
                      <li key={i}>{x}</li>
                    ))}
                  </ul>
                </div>
              )}

              {skills.length > 0 && (
                <div className="bg-white border border-slate-200/80 rounded-xl p-3.5 space-y-2">
                  <div className="font-bold text-slate-800">Kỹ năng & Phẩm chất</div>
                  <div className="flex flex-wrap gap-1.5">
                    {skills.map((x, i) => (
                      <span key={i} className="px-2.5 py-1 rounded-lg bg-blue-50/70 text-slate-800 border border-blue-100 font-medium text-xs">
                        {x}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB: WORK EXPERIENCE (TIMELINE CARDS) */}
          {currentTab === 'jobs' && (
            <div className="space-y-2.5">
              {jobs.map((j, i) => {
                const from = formatMonthYear(j.fromMonth, j.fromYear);
                const to = formatMonthYear(j.toMonth, j.toYear);
                const period = [from, to].filter(Boolean).join(' – ');
                return (
                  <div key={i} className="bg-white border border-slate-200/80 rounded-xl p-3.5 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 text-xs">{j.title || j.company || 'Kinh nghiệm làm việc'}</div>
                        {j.company && j.title && <div className="text-slate-600 font-semibold mt-0.5">{j.company}</div>}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {period && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[11px] font-semibold">
                            {period}
                          </span>
                        )}
                        {j.salary && (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                            {j.salary}
                          </span>
                        )}
                      </div>
                    </div>
                    {j.address && (
                      <div className="text-[11px] text-slate-500 flex items-center gap-1">
                        <MapPin className="w-3 h-3 shrink-0 text-slate-400" />
                        <span>{j.address}</span>
                      </div>
                    )}
                    {j.description && (
                      <p className="text-xs text-slate-600 whitespace-pre-line leading-relaxed border-t border-slate-100 pt-2">
                        {j.description}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* TAB: EDUCATION, CERTIFICATES & ACHIEVEMENTS */}
          {currentTab === 'edu' && (
            <div className="space-y-3">
              {education.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Quá trình đào tạo</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {education.map((e, i) => {
                      const period = [e.from, e.to].filter(Boolean).join(' – ');
                      return (
                        <div key={i} className="bg-white border border-slate-200/80 rounded-xl p-3 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-bold text-slate-900">{e.school || 'Cơ sở đào tạo'}</span>
                            {period && <span className="font-mono text-[10px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded shrink-0">{period}</span>}
                          </div>
                          {e.major && <div className="text-slate-700 font-medium">{e.major}</div>}
                          <div className="flex flex-wrap gap-1.5 pt-0.5 text-[11px] text-slate-500">
                            {e.level && <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">{e.level}</span>}
                            {e.mode && <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600">{e.mode}</span>}
                            {e.grade && <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-semibold">Xếp loại: {e.grade}</span>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {certificates.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Chứng chỉ</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {certificates.map((c, i) => (
                      <div key={i} className="bg-white border border-slate-200/80 rounded-xl p-3 flex items-start gap-2.5">
                        <Award className="w-4 h-4 text-[#0073C1] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900">{c.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {[c.issuer, [c.from, c.to].filter(Boolean).join(' – ')].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {achievements.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Thành tích</div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    {achievements.map((a, i) => (
                      <div key={i} className="bg-white border border-slate-200/80 rounded-xl p-3 flex items-start gap-2.5">
                        <Sparkles className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900">{a.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {[a.issuer, [a.from, a.to].filter(Boolean).join(' – ')].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB: FAMILY */}
          {currentTab === 'family' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {family.map((f, i) => (
                <div key={i} className="bg-white border border-slate-200/80 rounded-xl p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">{f.name || 'Người thân'}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {f.relation && <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold text-[10px]">{f.relation}</span>}
                      {f.born && <span className="text-[11px] text-slate-400 font-mono">{f.born}</span>}
                    </div>
                  </div>
                  {f.job && <div className="text-slate-600">{f.job}</div>}
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                    {f.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3 h-3 text-slate-400" /> {f.phone}
                      </span>
                    )}
                    {f.address && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-slate-400" /> {f.address}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
