/**
 * CV of a learner (/app/sales/learners?id=…): upload a CV (PDF, Word, Excel – the bank application form
 * included), the server keeps it privately and reads it; staff review what it says field by field and
 * keep what is right. What has no field of its own (schooling, jobs, family…) is shown from the last read.
 */
import React, { useRef, useState } from 'react';
import { CheckSquare, Download, FileText, FileUp, Loader2, RefreshCw, Square, X } from 'lucide-react';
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

  return (
    <div className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-3.5 shadow-2xs text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-sm text-slate-900">CV của học viên</h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                  hasCv
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-500 border-slate-200'
                }`}
              >
                {hasCv ? 'Đã tải lên' : 'Chưa có CV'}
              </span>
            </div>
            <p className="text-slate-500 mt-0.5 leading-relaxed">
              Hỗ trợ PDF, Word (.docx) hoặc Excel (.xlsx) – kể cả mẫu “Thông tin ứng viên” của ngân hàng. Hệ thống tự động trích xuất để bạn duyệt trước khi lưu.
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
                {reading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />} {hasCv ? 'Thay CV' : 'Tải lên CV'}
              </button>
            </>
          )}
        </div>
      </div>
      {error && <p className="text-red-600 font-bold bg-red-50 border border-red-200 rounded-xl px-3 py-2">{error}</p>}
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

const TABLES: { key: keyof CvDetails; title: string; columns: [string, string][] }[] = [
  { key: 'education', title: 'Quá trình đào tạo', columns: [['from', 'Từ'], ['to', 'Đến'], ['school', 'Trường'], ['major', 'Chuyên ngành'], ['level', 'Trình độ'], ['mode', 'Hình thức'], ['grade', 'Xếp loại']] },
  { key: 'certificates', title: 'Chứng chỉ', columns: [['name', 'Chứng chỉ / khóa học'], ['issuer', 'Nơi cấp'], ['from', 'Từ'], ['to', 'Đến']] },
  { key: 'achievements', title: 'Thành tích', columns: [['name', 'Thành tích'], ['issuer', 'Nơi công nhận'], ['from', 'Từ'], ['to', 'Đến']] },
  { key: 'jobs', title: 'Nơi làm việc', columns: [['company', 'Công ty'], ['title', 'Vị trí'], ['fromMonth', 'Từ tháng'], ['fromYear', 'Năm'], ['toMonth', 'Đến tháng'], ['toYear', 'Năm'], ['salary', 'Mức lương'], ['address', 'Địa chỉ'], ['description', 'Mô tả công việc']] },
  { key: 'family', title: 'Gia đình', columns: [['name', 'Họ và tên'], ['relation', 'Quan hệ'], ['born', 'Năm sinh'], ['job', 'Nghề nghiệp'], ['phone', 'Điện thoại'], ['address', 'Địa chỉ']] }
];

/** What the last CV read gave beyond the learner's fields. */
export const CvDetailsView: React.FC<{ details: CvDetails }> = ({ details }) => {
  const facts = [
    ['Chiều cao / cân nặng', details.heightWeight],
    ['Biết tin tuyển dụng qua', details.sourceChannel]
  ].filter(([, v]) => v);
  const tables = TABLES.filter((t) => ((details[t.key] as Row[] | undefined) || []).length);
  const lists = [
    ['Mục tiêu', details.objective],
    ['Kỹ năng / phẩm chất', details.skills]
  ].filter(([, v]) => (v as string[] | undefined)?.length) as [string, string[]][];
  if (!facts.length && !tables.length && !lists.length) return null;
  return (
    <details className="bg-white border border-slate-200 rounded-xl p-3" open>
      <summary className="font-bold text-slate-800 cursor-pointer">Thông tin thêm từ CV</summary>
      <div className="space-y-3 mt-2">
        {facts.length > 0 && (
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            {facts.map(([k, v]) => <span key={k}><span className="text-slate-500">{k}:</span> <b>{v}</b></span>)}
          </div>
        )}
        {tables.map((t) => {
          const rows = details[t.key] as Row[];
          const cols = t.columns.filter(([c]) => rows.some((r) => r[c]));
          return (
            <div key={t.key} className="overflow-x-auto">
              <div className="font-bold text-slate-700 mb-1">{t.title}</div>
              <table className="w-full border border-slate-100">
                <thead className="bg-slate-50 text-left text-slate-500">
                  <tr>{cols.map(([c, label]) => <th key={c} className="px-2 py-1">{label}</th>)}</tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={i} className="border-t border-slate-100 align-top">
                      {cols.map(([c]) => <td key={c} className="px-2 py-1 whitespace-pre-line">{r[c] || ''}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        })}
        {lists.map(([title, items]) => (
          <div key={title}>
            <div className="font-bold text-slate-700 mb-1">{title}</div>
            <ul className="list-disc pl-5 text-slate-700">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </div>
        ))}
      </div>
    </details>
  );
};
