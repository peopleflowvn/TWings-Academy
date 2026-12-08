/**
 * Học viên (/app/sales/learners): one record per person, whatever courses they register for.
 *   (no id)  the list: search, "my learners", registrations and paid per learner
 *   ?id=<id> one learner: personal details (edited here, copied to every registration), the courses
 *            registered (stage, payment, learning), the history of every registration, appointments
 *            and jobs; register for another course; merge two records of the same person.
 * Each registration opens in the lead workspace (/app/sales/crm?orderId=…).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Briefcase,
  Building2,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  FileText,
  GitMerge,
  GraduationCap,
  History,
  Link2,
  Loader2,
  Mail,
  MapPin,
  MessageCircle,
  MoreHorizontal,
  Phone,
  PhoneCall,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  StickyNote,
  Trash2,
  User,
  UserCheck,
  X
} from 'lucide-react';
import { API_ROOT, api, ApiError, Paginated } from '../../lib/api';
import { useIsSuperAdmin, useStaffCan } from '../../lib/lms';
import { navigate, useAppSearch } from '../router';
import { Course } from '../../types';
import { CatalogOptions, catalogItems, itemFields, ProgramOption } from '../catalog';
import { usePrograms } from '../data';
import { viDateToIso } from '../../lib/serverCollection';
import { CrmLists, useCrmLists, useStages, withCurrent } from '../../lib/crmLists';
import { StageGroup } from '../../lib/stages';
import { CMSEmailDetailModal } from '../../components/cms/CMSEmailDetailModal';
import { emailLogFromServer } from '../../lib/cmsCollections';
import { EMAIL_STATUS_LABELS } from '../../components/cms/emailCategories';
import { EmailSendLog } from '../../types';
import { LearnerMatchReview } from '../../components/cms/LearnerMatchReview';
import { CvDetails, LearnerCvBox } from '../../components/cms/LearnerCvImport';
import { UnifiedLearnerWorkspace } from '../../components/cms/UnifiedLearnerWorkspace';

interface LearnerRow {
  id: string;
  code: string;
  fullName: string;
  phone: string;
  email: string;
  university: string;
  ownerName: string;
  registrations: number;
  paidRegistrations: number;
  lastRegistrationAt: string | null;
}

export type LearnerRegistrationSummary = Registration;

interface Registration {
  id: string;
  orderCode: string;
  courseTitle: string;
  batchCohort: string;
  campaignCode: string;
  crmStatus: string;
  status: string;
  amount: number;
  totalPaidAmount: number;
  learningAccess: boolean;
  pic: string;
  source: string;
  trainingStatus: string;
  lmsStatus: string;
  progress: number | null;
  createdAt: string;
}

interface LearnerDetail extends Omit<LearnerRow, 'registrations'> {
  owner: string | null;
  birthDate: string | null;
  gender: string;
  area: string;
  citizenId: string;
  issuedPlace: string;
  permanentAddress: string;
  currentResidence: string;
  educationLevel: string;
  major: string;
  graduationYear: string;
  contactPersonName: string;
  contactPersonPhone: string;
  contactRelation: string;
  cvLink: string;
  hasCv: boolean;
  cvDetails: CvDetails;
  birthPlace: string;
  issuedDate: string | null;
  maritalStatus: string;
  desiredPosition: string;
  desiredLocation: string;
  expectedSalary: string;
  workExperience: string;
  certificates: string;
  note: string;
  createdAt: string;
  registrations: Registration[];
  history: {
    id: string;
    type: string;
    title: string;
    content: string;
    actor: string;
    timestamp: string;
    orderId: string | null;
    orderCode: string;
    courseTitle: string;
    /** An e-mail of the send log (automatic or by hand): its delivery status and the message itself. */
    email: { logId: string; subject: string; templateCode: string; templateName: string; status: string; statusLabel: string; openedAt: string | null; error: string; sentBy: string } | null;
  }[];
  appointments: { id: string; orderId: string; startsAt: string; channel: string; status: string; staffName: string; note: string }[];
  placements: { id: string; orderId: string; employer: string; jobTitle: string; stage: string; startDate: string | null }[];
}

const vnd = (n?: number) => `${new Intl.NumberFormat('vi-VN').format(n || 0)} ₫`;
// The API sends dates as dd/mm/yyyy and some values (placements) as ISO.
const day = (value?: string | null) => {
  if (!value) return '–';
  if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(value)) return value.slice(0, 10);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString('vi-VN');
};
const EMAIL_STATUS_TONE: Record<string, string> = {
  delivered: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  opened: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  clicked: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  sent: 'bg-blue-50 text-blue-700 border-blue-200',
  queued: 'bg-amber-50 text-amber-700 border-amber-200',
  simulated: 'bg-amber-50 text-amber-700 border-amber-200',
  bounced: 'bg-red-50 text-red-700 border-red-200',
  complained: 'bg-red-50 text-red-700 border-red-200',
  failed: 'bg-red-50 text-red-700 border-red-200'
};

const openRegistration = (orderId: string) => navigate(`/sales/crm?orderId=${encodeURIComponent(orderId)}`);
const errorText = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : 'Thao tác thất bại.');

export const LearnersPage: React.FC<{ courses: Course[] }> = ({ courses }) => {
  const search = useAppSearch();
  const programs = usePrograms();
  const id = search.get('id');
  const orderId = search.get('orderId');
  return id ? (
    <UnifiedLearnerWorkspace
      key={id}
      variant="page"
      learnerId={id}
      initialOrderId={orderId}
      courses={courses}
      programs={programs}
    />
  ) : (
    <LearnerList />
  );
};

// ---------------------------------------------------------------- list
const PAGE_SIZE = 50;

const LearnerList: React.FC = () => {
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<LearnerRow[]>([]);
  const [count, setCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => setPage(1), [query, mine]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (query) params.set('search', query);
    if (mine) params.set('mine', '1');
    api
      .get<Paginated<LearnerRow>>(`/staff/learners/?${params}`)
      .then((res) => {
        if (!live) return;
        setRows(res.results);
        setCount(res.count);
        setError('');
      })
      .catch((e) => live && setError(errorText(e)))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [query, mine, page]);

  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        <div>
          <h2 className="font-bold text-slate-900">Học viên</h2>
          <p className="text-xs text-slate-500">
            Mỗi người một hồ sơ, dù đăng ký bao nhiêu khóa. Thông tin cá nhân sửa ở hồ sơ học viên và được áp dụng cho mọi đăng ký của người đó.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Tên, SĐT, email, mã học viên, trường…" className="w-full pl-8 pr-3 py-2 border border-slate-200 rounded-xl" />
          </div>
          <label className="px-3 py-2 border border-slate-200 rounded-xl flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Học viên tôi phụ trách
          </label>
        </div>
        {error && <p className="text-xs text-red-600">{error}</p>}
      </div>

      <LearnerMatchReview />

      <div className={`bg-white rounded-2xl border border-slate-200 overflow-x-auto ${loading ? 'opacity-60' : ''}`}>
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="px-3 py-2">Học viên</th>
              <th className="px-3 py-2">Liên hệ</th>
              <th className="px-3 py-2">Trường</th>
              <th className="px-3 py-2 text-center">Khóa đã đăng ký</th>
              <th className="px-3 py-2 text-center">Đã đóng phí</th>
              <th className="px-3 py-2">Tư vấn viên phụ trách</th>
              <th className="px-3 py-2">Đăng ký gần nhất</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} onClick={() => navigate(`/sales/learners?id=${r.id}`)} className="border-t border-slate-100 hover:bg-blue-50/40 cursor-pointer">
                <td className="px-3 py-2">
                  <div className="font-bold text-slate-900">{r.fullName}</div>
                  <div className="font-mono text-[10px] text-slate-400">{r.code}</div>
                </td>
                <td className="px-3 py-2 text-slate-600">
                  <div>{r.phone}</div>
                  <div className="text-[10px]">{r.email}</div>
                </td>
                <td className="px-3 py-2">{r.university || <span className="text-slate-300">–</span>}</td>
                <td className="px-3 py-2 text-center font-bold">{r.registrations}</td>
                <td className="px-3 py-2 text-center">{r.paidRegistrations}</td>
                <td className="px-3 py-2">{r.ownerName || <span className="text-slate-400">Chưa có</span>}</td>
                <td className="px-3 py-2">{day(r.lastRegistrationAt)}</td>
              </tr>
            ))}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">Không có học viên phù hợp.</td></tr>
            )}
          </tbody>
        </table>
        {pages > 1 && (
          <div className="flex items-center justify-between px-3 py-2 border-t border-slate-100 text-xs text-slate-600">
            <span>{count} học viên</span>
            <div className="flex items-center gap-1">
              <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer" title="Trang trước"><ChevronLeft className="w-3.5 h-3.5" /></button>
              <span className="px-2">Trang {page}/{pages}</span>
              <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer" title="Trang sau"><ChevronRight className="w-3.5 h-3.5" /></button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- one learner
// `list`: the CRM list (danh mục) the field picks from; 'suggest' offers it while typing anything.
interface FieldDef {
  key: keyof LearnerDetail;
  label: string;
  type?: 'date' | 'select' | 'suggest' | 'textarea';
  list?: Exclude<keyof CrmLists, 'stages'>;
  span?: 2 | 3 | 4 | 6;
  placeholder?: string;
}

const PERSONAL_CONTACT: FieldDef[] = [
  { key: 'fullName', label: 'Họ và tên *', span: 2, placeholder: 'Nguyễn Văn A' },
  { key: 'phone', label: 'Số điện thoại', span: 2, placeholder: '09xx xxx xxx' },
  { key: 'email', label: 'Email', span: 2, placeholder: 'email@domain.com' }
];
const PERSONAL_IDENTITY: FieldDef[] = [
  { key: 'birthDate', label: 'Ngày sinh', type: 'date', span: 2 },
  { key: 'gender', label: 'Giới tính', type: 'select', list: 'genders', span: 2 },
  { key: 'maritalStatus', label: 'Tình trạng hôn nhân', span: 2, placeholder: 'Độc thân / Đã kết hôn' },
  { key: 'birthPlace', label: 'Nơi sinh', span: 3, placeholder: 'Tỉnh / Thành phố' },
  { key: 'area', label: 'Khu vực (tỉnh/thành)', type: 'select', list: 'provinces', span: 3 }
];
const PERSONAL_LEGAL: FieldDef[] = [
  { key: 'citizenId', label: 'Số CCCD', span: 2, placeholder: '12 chữ số' },
  { key: 'issuedDate', label: 'Ngày cấp CCCD', type: 'date', span: 2 },
  { key: 'issuedPlace', label: 'Nơi cấp CCCD', span: 2, placeholder: 'Cục CS QLHC về TTXH' },
  { key: 'currentResidence', label: 'Nơi ở hiện tại', span: 3, placeholder: 'Số nhà, đường, quận/huyện, tỉnh/thành' },
  { key: 'permanentAddress', label: 'Địa chỉ thường trú', span: 3, placeholder: 'Theo CCCD / hộ khẩu' }
];
const PERSONAL: FieldDef[] = [...PERSONAL_CONTACT, ...PERSONAL_IDENTITY, ...PERSONAL_LEGAL];

const EDU_SCHOOL: FieldDef[] = [
  { key: 'educationLevel', label: 'Trình độ', type: 'select', list: 'educationLevels', span: 2 },
  { key: 'university', label: 'Trường', type: 'suggest', list: 'universities', span: 4, placeholder: 'Nhập hoặc chọn tên trường…' },
  { key: 'major', label: 'Ngành học', span: 4, placeholder: 'Tài chính - Ngân hàng, Kế toán…' },
  { key: 'graduationYear', label: 'Năm tốt nghiệp', span: 2, placeholder: 'VD: 2026' }
];
const EDU_EMERGENCY: FieldDef[] = [
  { key: 'contactPersonName', label: 'Người liên hệ khi cần', span: 2, placeholder: 'Họ và tên' },
  { key: 'contactPersonPhone', label: 'SĐT người liên hệ', span: 2, placeholder: '09xx xxx xxx' },
  { key: 'contactRelation', label: 'Quan hệ', span: 2, placeholder: 'Bố / Mẹ / Anh chị…' }
];
const EDUCATION: FieldDef[] = [...EDU_SCHOOL, ...EDU_EMERGENCY];

// Read from the CV (or typed): what the learner applies for and has done.
const CAREER_GOALS: FieldDef[] = [
  { key: 'desiredPosition', label: 'Vị trí ứng tuyển', span: 2, placeholder: 'QHKH, Giao dịch viên…' },
  { key: 'desiredLocation', label: 'Nơi làm việc mong muốn', span: 2, placeholder: 'Hà Nội, TP. HCM…' },
  { key: 'expectedSalary', label: 'Thu nhập mong muốn', span: 2, placeholder: 'VD: 12 - 15 triệu' }
];
const CAREER_DETAILS: FieldDef[] = [
  { key: 'workExperience', label: 'Kinh nghiệm làm việc', type: 'textarea', span: 6, placeholder: 'Tóm tắt quá trình làm việc, thực tập…' },
  { key: 'certificates', label: 'Chứng chỉ', type: 'textarea', span: 6, placeholder: 'IELTS, TOEIC, Tin học văn phòng, Chứng chỉ hành nghề…' }
];
const CAREER: FieldDef[] = [...CAREER_GOALS, ...CAREER_DETAILS];

const SPAN_CLASS: Record<NonNullable<FieldDef['span']>, string> = {
  2: 'sm:col-span-2',
  3: 'sm:col-span-3',
  4: 'sm:col-span-4',
  6: 'sm:col-span-6'
};

const DATES = ['birthDate', 'issuedDate'];
const EDITABLE = [...PERSONAL, ...EDUCATION, ...CAREER].map((f) => f.key as string).concat('note');

const STAGE_TONE: Record<StageGroup, string> = {
  onboard: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  paid: 'bg-teal-50 text-teal-700 border-teal-200',
  open: 'bg-blue-50 text-[#0073C1] border-blue-200',
  call_again: 'bg-amber-50 text-amber-700 border-amber-200',
  closed: 'bg-slate-100 text-slate-500 border-slate-200'
};

const initialsOf = (name?: string) => {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const relativeTime = (iso?: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return 'Vừa xong';
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} giờ trước`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay} ngày trước`;
  return d.toLocaleDateString('vi-VN');
};

export interface LearnerProfileProps {
  id: string;
  courses: Course[];
  /** True when rendered inside the Kanban/CRM modal overlay. */
  embedded?: boolean;
  /** Mode switcher bar (Profile <-> Submission) rendered in the top bar. */
  modeSwitcher?: React.ReactNode;
  /** Switch in-place to Submission mode for a given orderId instead of navigating away. */
  onOpenSubmission?: (orderId: string) => void;
  /** Report loaded registrations up to UnifiedLearnerWorkspace so the switcher dropdown stays populated. */
  onRegistrationsLoaded?: (regs: Registration[]) => void;
  /** Notify parent when learner data / CV / owner / merge changed. */
  onLearnerUpdated?: () => void;
  /** Notify parent when learner is permanently deleted. */
  onDeleted?: () => void;
}

export const LearnerProfile: React.FC<LearnerProfileProps> = ({
  id,
  courses,
  embedded = false,
  modeSwitcher,
  onOpenSubmission,
  onRegistrationsLoaded,
  onLearnerUpdated,
  onDeleted
}) => {
  const openReg = useCallback(
    (orderId: string) => {
      if (onOpenSubmission) onOpenSubmission(orderId);
      else openRegistration(orderId);
    },
    [onOpenSubmission]
  );
  const canEdit = useStaffCan('crm.edit_status');
  const canAssign = useStaffCan('crm.assign_pic');
  const superAdmin = useIsSuperAdmin();
  const lists = useCrmLists();
  const stages = useStages();
  const [learner, setLearner] = useState<LearnerDetail | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<'courses' | 'details' | 'history' | 'meetings'>('courses');
  const [courseFilter, setCourseFilter] = useState<'all' | 'paid' | 'unpaid'>('all');
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'email' | 'activity'>('all');
  const [historySearch, setHistorySearch] = useState('');
  const [openedEmail, setOpenedEmail] = useState<EmailSendLog | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [consultants, setConsultants] = useState<{ id: string; name: string }[]>([]);
  const [registering, setRegistering] = useState(false);
  const [merging, setMerging] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const actionsRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const programs = usePrograms();

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (actionsRef.current && !actionsRef.current.contains(e.target as Node)) {
        setActionsOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const copyText = (value: string, key: string) => {
    navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  /** Super admin: the learner and every registration (with its payments), for good. */
  const remove = async () => {
    if (!learner) return;
    setActionsOpen(false);
    const n = learner.registrations.length;
    const what = n ? `\n\nXóa luôn ${n} đăng ký của học viên (kèm thanh toán, hoàn tiền, chứng chỉ).` : '';
    if (!window.confirm(`Xóa hẳn học viên "${learner.fullName}"? Không hoàn tác được (tài khoản Moodle giữ nguyên).${what}`)) return;
    try {
      await api.delete(`/staff/learners/${id}/`);
      if (onDeleted) onDeleted();
      else navigate('/sales/learners');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Không xóa được học viên.');
    }
  };

  const onRegsRef = useRef(onRegistrationsLoaded);
  onRegsRef.current = onRegistrationsLoaded;

  const load = useCallback(async () => {
    try {
      const data = await api.get<LearnerDetail>(`/staff/learners/${id}/`);
      setLearner(data);
      setForm(Object.fromEntries(EDITABLE.map((k) => [k, ((data as unknown as Record<string, unknown>)[k] as string) || ''])));
      onRegsRef.current?.(data.registrations);
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
  }, [id]);

  useEffect(() => {
    load();
    api.get<{ id: string; name: string }[]>('/staff/consultants/').then(setConsultants).catch(() => setConsultants([]));
  }, [load]);

  const dirty = useMemo(() => {
    if (!learner) return {};
    const current = learner as unknown as Record<string, unknown>;
    return Object.fromEntries(
      EDITABLE.filter((k) => (form[k] || '') !== ((current[k] as string) || '')).map((k) => [k, form[k] || (DATES.includes(k) ? null : '')])
    );
  }, [form, learner]);

  const dirtyKeys = useMemo(() => Object.keys(dirty), [dirty]);
  const dirtyCount = dirtyKeys.length;

  const resetForm = () => {
    if (!learner) return;
    setForm(Object.fromEntries(EDITABLE.map((k) => [k, ((learner as unknown as Record<string, unknown>)[k] as string) || ''])));
    setError('');
  };

  const save = useCallback(async () => {
    if (!Object.keys(dirty).length) return;
    if (!form.fullName?.trim()) {
      setError('Cần họ tên.');
      return;
    }
    setSaving(true);
    try {
      await api.patch(`/staff/learners/${id}/`, dirty);
      await load();
      onLearnerUpdated?.();
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setSaving(false);
    }
  }, [dirty, form.fullName, id, load]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's' && canEdit && dirtyCount > 0) {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canEdit, dirtyCount, save]);

  const changeOwner = async (ownerId: string) => {
    try {
      await api.patch(`/staff/learners/${id}/`, { ownerId: ownerId || null });
      await load();
      onLearnerUpdated?.();
    } catch (e) {
      setError(errorText(e));
    }
  };

  const jumpToNote = () => {
    setTab('details');
    setTimeout(() => noteRef.current?.focus(), 80);
  };

  if (!learner) {
    return error ? (
      <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-sm text-red-700 flex items-center gap-3">
        <AlertCircle className="w-5 h-5 shrink-0" />
        <div>
          <div className="font-bold">Không tải được hồ sơ học viên</div>
          <div className="text-xs mt-0.5">{error}</div>
        </div>
      </div>
    ) : (
      <div className="space-y-4 animate-pulse">
        <div className="bg-white rounded-2xl border border-slate-200 h-36" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="bg-white rounded-2xl border border-slate-200 h-24" />
          ))}
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <div className="xl:col-span-8 bg-white rounded-2xl border border-slate-200 h-80" />
          <div className="xl:col-span-4 bg-white rounded-2xl border border-slate-200 h-80" />
        </div>
      </div>
    );
  }

  const regs = learner.registrations;
  const activeRegs = regs.filter((r) => r.status !== 'cancelled' && r.status !== 'refunded');
  const paidCount = regs.filter((r) => r.status === 'paid').length;
  const totalAmount = activeRegs.reduce((sum, r) => sum + (r.amount || 0), 0);
  const totalPaid = activeRegs.reduce((sum, r) => sum + (r.totalPaidAmount || 0), 0);
  const remainingAmount = Math.max(0, totalAmount - totalPaid);
  const learningCount = regs.filter((r) => r.learningAccess).length;
  const progressValues = regs.map((r) => r.progress).filter((p): p is number => p !== null && p !== undefined);
  const avgProgress = progressValues.length ? Math.round(progressValues.reduce((a, b) => a + b, 0) / progressValues.length) : null;

  const profileFields = [...PERSONAL, ...EDUCATION, ...CAREER];
  const filledFields = profileFields.filter((f) => Boolean((learner as unknown as Record<string, unknown>)[f.key])).length;
  const profilePercent = Math.round((filledFields / profileFields.length) * 100);

  const personalFilled = PERSONAL.filter((f) => Boolean(form[f.key as string])).length;
  const educationFilled = EDUCATION.filter((f) => Boolean(form[f.key as string])).length;
  const careerFilled = CAREER.filter((f) => Boolean(form[f.key as string])).length;

  const filteredRegs = regs.filter((r) => {
    if (courseFilter === 'paid') return r.status === 'paid';
    if (courseFilter === 'unpaid') return r.status !== 'paid' && r.status !== 'cancelled' && r.status !== 'refunded';
    return true;
  });

  const emailCount = learner.history.filter((h) => h.email).length;
  const activityCount = learner.history.length - emailCount;
  const normalizedSearch = historySearch.trim().toLowerCase();
  const shownHistory = learner.history.filter((h) => {
    const matchesTab = historyFilter === 'all' || (historyFilter === 'email') === Boolean(h.email);
    if (!matchesTab) return false;
    if (!normalizedSearch) return true;
    return [h.title, h.content, h.actor, h.courseTitle, h.orderCode, h.email?.templateName]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(normalizedSearch));
  });

  const nowTs = Date.now();
  const upcomingAppointments = learner.appointments
    .filter((a) => new Date(a.startsAt).getTime() >= nowTs)
    .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
  const nextAppointment = upcomingAppointments[0] || null;
  const meetingsTotal = learner.appointments.length + learner.placements.length;

  const phoneClean = (learner.phone || '').replace(/[^0-9]/g, '');

  const primaryBadge =
    learningCount > 0
      ? { label: 'Đang học', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500' }
      : paidCount > 0
      ? { label: 'Đã đóng phí', tone: 'bg-teal-50 text-teal-700 border-teal-200', dot: 'bg-teal-500' }
      : regs.length > 0
      ? { label: 'Đang tuyển sinh', tone: 'bg-blue-50 text-[#0073C1] border-blue-200', dot: 'bg-[#0073C1]' }
      : { label: 'Hồ sơ mới', tone: 'bg-slate-100 text-slate-600 border-slate-200', dot: 'bg-slate-400' };

  /** The e-mail as it was sent (body, delivery events), from the send log. */
  const openEmail = async (logId: string) => {
    try {
      setOpenedEmail(emailLogFromServer(await api.get(`/staff/email-logs/${logId}/`)));
    } catch (e) {
      setError(errorText(e));
    }
  };

  const renderField = (f: FieldDef) => {
    const key = f.key as string;
    const isModified = dirtyKeys.includes(key);
    const val = form[key] || '';
    if (onlyEmpty && val.trim() && !isModified) return null;

    const inputClass = `w-full px-3 py-2 text-sm border rounded-xl transition-colors focus:outline-none focus:border-[#0073C1] focus:ring-2 focus:ring-[#0073C1]/15 disabled:bg-slate-50 disabled:text-slate-500 ${
      isModified ? 'border-amber-400 bg-amber-50/40' : 'border-slate-200 bg-white hover:border-slate-300'
    }`;

    return (
      <label key={key} className={`block ${SPAN_CLASS[f.span || 2]}`}>
        <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 mb-1.5">
          <span>{f.label}</span>
          {isModified && (
            <span className="px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">Đã sửa</span>
          )}
        </span>
        {f.type === 'select' ? (
          <select
            disabled={!canEdit}
            value={val}
            onChange={(e) => setForm({ ...form, [key]: e.target.value })}
            className={inputClass}
          >
            {withCurrent(['', ...(f.list ? lists[f.list] : [])], val).map((o) => (
              <option key={o} value={o}>
                {o || 'Chưa rõ'}
              </option>
            ))}
          </select>
        ) : f.type === 'textarea' ? (
          <textarea
            disabled={!canEdit}
            rows={4}
            placeholder={f.placeholder}
            value={val}
            onChange={(e) => setForm({ ...form, [key]: e.target.value })}
            className={inputClass}
          />
        ) : f.type === 'suggest' ? (
          <>
            <input
              disabled={!canEdit}
              list={`list-${key}`}
              placeholder={f.placeholder}
              value={val}
              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
              className={inputClass}
            />
            <datalist id={`list-${key}`}>
              {(f.list ? lists[f.list] : []).map((o) => (
                <option key={o} value={o} />
              ))}
            </datalist>
          </>
        ) : (
          <input
            disabled={!canEdit}
            type={f.type === 'date' ? 'date' : 'text'}
            placeholder={f.placeholder}
            value={(f.type === 'date' ? viDateToIso(val) : val) || ''}
            onChange={(e) => setForm({ ...form, [key]: e.target.value })}
            className={inputClass}
          />
        )}
      </label>
    );
  };

  return (
    <div className={`space-y-5 ${embedded ? 'pb-6' : 'pb-16'}`}>
      {/* =================================================================== */}
      {/* 1. TOP BREADCRUMB & PROFILE HERO HEADER                             */}
      {/* =================================================================== */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        {modeSwitcher && (
          <div className="px-5 py-2.5 bg-slate-50/95 border-b border-slate-200/80">
            {modeSwitcher}
          </div>
        )}
        {/* Top utility strip */}
        <div className="px-5 py-2.5 bg-slate-50/60 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-500 min-w-0">
            {!embedded && (
              <>
                <button
                  type="button"
                  onClick={() => navigate('/sales/learners')}
                  className="inline-flex items-center gap-1.5 font-semibold text-slate-600 hover:text-[#0073C1] transition-colors cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Danh sách học viên</span>
                </button>
                <span className="text-slate-300">/</span>
              </>
            )}
            <span className="font-mono text-slate-700 font-semibold truncate">{learner.code}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => copyText(window.location.href, 'link')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 font-semibold transition-colors cursor-pointer"
              title="Sao chép đường dẫn hồ sơ học viên"
            >
              {copiedKey === 'link' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Link2 className="w-3.5 h-3.5" />}
              <span>{copiedKey === 'link' ? 'Đã chép link' : 'Chép link'}</span>
            </button>

            {(canAssign || superAdmin) && (
              <div className="relative" ref={actionsRef}>
                <button
                  type="button"
                  onClick={() => setActionsOpen((o) => !o)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 font-semibold transition-colors cursor-pointer"
                  aria-label="Thao tác khác"
                  title="Thao tác khác"
                >
                  <MoreHorizontal className="w-4 h-4" />
                  <span className="hidden sm:inline">Thao tác</span>
                </button>
                {actionsOpen && (
                  <div className="absolute right-0 mt-1.5 w-52 bg-white rounded-xl border border-slate-200 shadow-lg py-1.5 z-30 text-xs">
                    {canAssign && (
                      <button
                        type="button"
                        onClick={() => {
                          setActionsOpen(false);
                          setMerging(true);
                        }}
                        className="w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50 font-semibold flex items-center gap-2 cursor-pointer"
                      >
                        <GitMerge className="w-3.5 h-3.5 text-slate-500" />
                        <span>Gộp hồ sơ trùng</span>
                      </button>
                    )}
                    {superAdmin && (
                      <>
                        {canAssign && <div className="my-1 border-t border-slate-100" />}
                        <button
                          type="button"
                          onClick={remove}
                          className="w-full px-3.5 py-2 text-left text-red-600 hover:bg-red-50 font-semibold flex items-center gap-2 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Xóa học viên</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Main Hero Content */}
        <div className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <div className="relative shrink-0">
              <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-[#2C93E8] to-[#0073C1] text-white font-black text-lg flex items-center justify-center shadow-sm ring-4 ring-blue-50">
                {initialsOf(learner.fullName)}
              </div>
              <span
                className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full border-2 border-white ${primaryBadge.dot}`}
                title={primaryBadge.label}
              />
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-black text-slate-900 tracking-tight truncate">{learner.fullName}</h1>
                <button
                  type="button"
                  onClick={() => copyText(learner.code, 'code')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200/80 text-slate-700 font-mono text-xs font-semibold transition-colors cursor-pointer"
                  title="Sao chép mã học viên"
                >
                  <span>{learner.code}</span>
                  {copiedKey === 'code' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3 text-slate-400" />}
                </button>
                <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${primaryBadge.tone}`}>
                  <span className={`w-1.5 h-1.5 rounded-full ${primaryBadge.dot}`} />
                  {primaryBadge.label}
                </span>
                {learner.hasCv ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                    <FileText className="w-3 h-3" /> Đã có CV
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setTab('details')}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-50 hover:bg-blue-50 text-slate-500 hover:text-[#0073C1] border border-dashed border-slate-300 hover:border-blue-300 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Chưa có CV
                  </button>
                )}
              </div>

              {/* Contact & Quick Identity Row */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
                {learner.phone ? (
                  <div className="inline-flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-[#0073C1]" />
                    <a href={`tel:${learner.phone}`} className="font-mono font-semibold text-slate-800 hover:text-[#0073C1]">
                      {learner.phone}
                    </a>
                    <button
                      type="button"
                      onClick={() => copyText(learner.phone, 'phone')}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                      title="Sao chép SĐT"
                    >
                      {copiedKey === 'phone' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    </button>
                    {phoneClean && (
                      <a
                        href={`https://zalo.me/${phoneClean}`}
                        target="_blank"
                        rel="noreferrer"
                        className="ml-1 px-1.5 py-0.5 rounded bg-blue-50 text-[#0068FF] hover:bg-blue-100 font-bold text-[11px] transition-colors"
                      >
                        Zalo
                      </a>
                    )}
                  </div>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-slate-400">
                    <Phone className="w-3.5 h-3.5" /> Chưa có SĐT
                  </span>
                )}

                {learner.email && (
                  <div className="inline-flex items-center gap-1.5 min-w-0">
                    <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <a href={`mailto:${learner.email}`} className="hover:text-[#0073C1] truncate max-w-[240px]">
                      {learner.email}
                    </a>
                    <button
                      type="button"
                      onClick={() => copyText(learner.email, 'email')}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                      title="Sao chép email"
                    >
                      {copiedKey === 'email' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                    </button>
                  </div>
                )}

                {learner.university && (
                  <span className="inline-flex items-center gap-1.5 text-slate-500">
                    <GraduationCap className="w-3.5 h-3.5 text-slate-400" />
                    <span className="truncate max-w-[220px]">{learner.university}</span>
                  </span>
                )}

                {learner.area && (
                  <span className="inline-flex items-center gap-1 text-slate-500">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    <span>{learner.area}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Primary Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTab('details')}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              title="Xem / tải lên CV và trích xuất thông tin"
            >
              <FileText className="w-4 h-4 text-[#0073C1]" />
              <span>{learner.hasCv ? 'Hồ sơ & CV' : 'Thêm CV'}</span>
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => setRegistering(true)}
                className="px-4 py-2 rounded-xl bg-[#0073C1] hover:bg-[#005fa3] text-white font-bold text-xs inline-flex items-center gap-1.5 shadow-xs transition-all active:scale-[0.98] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Đăng ký thêm khóa</span>
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="mx-5 mb-4 px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </span>
            <button type="button" onClick={() => setError('')} className="text-red-500 hover:text-red-700 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* =================================================================== */}
      {/* 2. SMART KPI SUMMARY STRIP                                          */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {/* KPI 1: Courses */}
        <button
          type="button"
          onClick={() => setTab('courses')}
          className="text-left bg-white rounded-2xl border border-slate-200/90 p-4 hover:border-blue-300 transition-all shadow-2xs cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Khóa đã đăng ký</span>
            <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#0073C1] flex items-center justify-center group-hover:scale-105 transition-transform">
              <BookOpen className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-slate-900">{regs.length}</span>
            <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
              {paidCount} đã đóng đủ
            </span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-500">
            Hồ sơ tạo ngày {day(learner.createdAt)}
          </div>
        </button>

        {/* KPI 2: Tuition */}
        <button
          type="button"
          onClick={() => setTab('courses')}
          className="text-left bg-white rounded-2xl border border-slate-200/90 p-4 hover:border-emerald-300 transition-all shadow-2xs cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Tổng học phí đã đóng</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:scale-105 transition-transform">
              <CreditCard className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 text-xl font-black text-slate-900 font-mono tracking-tight truncate">
            {vnd(totalPaid)}
          </div>
          <div className="mt-1.5 text-[11px] flex items-center justify-between gap-2">
            <span className="text-slate-500 truncate">Phải thu: {vnd(totalAmount)}</span>
            {remainingAmount > 0 ? (
              <span className="font-bold text-amber-700 shrink-0">Còn {vnd(remainingAmount)}</span>
            ) : totalAmount > 0 ? (
              <span className="font-bold text-emerald-700 shrink-0">Hoàn tất</span>
            ) : null}
          </div>
        </button>

        {/* KPI 3: Learning Progress */}
        <button
          type="button"
          onClick={() => setTab('courses')}
          className="text-left bg-white rounded-2xl border border-slate-200/90 p-4 hover:border-indigo-300 transition-all shadow-2xs cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Đào tạo & LMS</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center group-hover:scale-105 transition-transform">
              <GraduationCap className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-slate-900">
              {avgProgress !== null ? `${avgProgress}%` : `${learningCount}`}
            </span>
            <span className="text-xs text-slate-500 font-medium">
              {avgProgress !== null ? 'tiến độ TB' : 'khóa được vào học'}
            </span>
          </div>
          <div className="mt-2">
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#2C93E8] to-indigo-500 rounded-full transition-all duration-300"
                style={{ width: `${avgProgress !== null ? avgProgress : learningCount > 0 ? 100 : 0}%` }}
              />
            </div>
          </div>
        </button>

        {/* KPI 4: Profile Completeness & CV */}
        <button
          type="button"
          onClick={() => setTab('details')}
          className="text-left bg-white rounded-2xl border border-slate-200/90 p-4 hover:border-amber-300 transition-all shadow-2xs cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Hoàn thiện hồ sơ</span>
            <div className="w-8 h-8 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center group-hover:scale-105 transition-transform">
              <Sparkles className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black text-slate-900">{profilePercent}%</span>
            <span className="text-xs text-slate-500 font-medium">
              ({filledFields}/{profileFields.length} mục)
            </span>
          </div>
          <div className="mt-2">
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  profilePercent >= 80 ? 'bg-emerald-500' : profilePercent >= 45 ? 'bg-[#0073C1]' : 'bg-amber-500'
                }`}
                style={{ width: `${profilePercent}%` }}
              />
            </div>
          </div>
        </button>
      </div>

      {/* =================================================================== */}
      {/* 3. MAIN 2-COLUMN WORKSPACE (8 COLS MAIN + 4 COLS CONTEXT SIDEBAR)   */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* LEFT: MAIN TABBED WORKSPACE */}
        <div className="xl:col-span-8 space-y-4 min-w-0">
          {/* Navigation Tabs */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar shadow-2xs">
            {(
              [
                { key: 'courses', label: 'Khóa học', count: regs.length, icon: BookOpen },
                { key: 'details', label: 'Hồ sơ & CV', count: dirtyCount > 0 ? dirtyCount : undefined, highlight: dirtyCount > 0, icon: User },
                { key: 'history', label: 'Nhật ký & Email', count: learner.history.length, icon: History },
                { key: 'meetings', label: 'Lịch hẹn & Việc làm', count: meetingsTotal, icon: CalendarClock }
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                    active
                      ? 'bg-[#0073C1] text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/80'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{item.label}</span>
                  {item.count !== undefined && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'highlight' in item && item.highlight
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* ---------------- TAB 1: COURSES & REGISTRATIONS ---------------- */}
          {tab === 'courses' && (
            <div className="space-y-3">
              {regs.length > 2 && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        ['all', `Tất cả (${regs.length})`],
                        ['paid', `Đã đóng đủ (${paidCount})`],
                        ['unpaid', `Chưa đóng đủ (${activeRegs.length - paidCount})`]
                      ] as const
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setCourseFilter(k)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                          courseFilter === k
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {filteredRegs.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200/90 p-10 text-center space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                    <BookOpen className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="font-bold text-slate-800 text-sm">
                      {regs.length === 0 ? 'Học viên chưa có đăng ký khóa học nào' : 'Không có khóa học nào thuộc bộ lọc này'}
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Tạo đăng ký mới để theo dõi tư vấn, học phí và tiến độ học tập trên Moodle.
                    </p>
                  </div>
                  {canEdit && regs.length === 0 && (
                    <button
                      type="button"
                      onClick={() => setRegistering(true)}
                      className="px-4 py-2 rounded-xl bg-[#0073C1] hover:bg-[#005fa3] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" /> Đăng ký khóa đầu tiên
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredRegs.map((r) => {
                    const group = stages.group(r.crmStatus);
                    const payPct = r.amount > 0 ? Math.min(100, Math.round(((r.totalPaidAmount || 0) / r.amount) * 100)) : r.status === 'paid' ? 100 : 0;
                    const payStatus =
                      r.status === 'paid'
                        ? { text: 'Đã đóng đủ', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
                        : r.status === 'refunded'
                        ? { text: 'Đã hoàn tiền', tone: 'bg-slate-100 text-slate-600 border-slate-200' }
                        : r.status === 'cancelled'
                        ? { text: 'Đã hủy', tone: 'bg-red-50 text-red-700 border-red-200' }
                        : (r.totalPaidAmount || 0) > 0
                        ? { text: 'Đóng một phần', tone: 'bg-amber-50 text-amber-700 border-amber-200' }
                        : { text: 'Chưa đóng phí', tone: 'bg-amber-50 text-amber-700 border-amber-200' };

                    return (
                      <div
                        key={r.id}
                        className="bg-white rounded-2xl border border-slate-200/90 hover:border-blue-300 transition-all shadow-2xs overflow-hidden"
                      >
                        {/* Card Header */}
                        <div className="p-4 flex flex-wrap items-start justify-between gap-3 border-b border-slate-100">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-bold text-sm text-slate-900">
                                {r.courseTitle || 'Chưa chọn khóa học'}
                              </h3>
                              <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${STAGE_TONE[group]}`}>
                                {stages.name(r.crmStatus)}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                              <span className="font-mono font-semibold text-slate-700">{r.orderCode}</span>
                              {r.campaignCode && (
                                <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-semibold text-[11px]">
                                  {r.campaignCode}
                                </span>
                              )}
                              {r.source && <span>· Nguồn: {r.source}</span>}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => openReg(r.id)}
                            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-[#0073C1] hover:text-white hover:border-[#0073C1] text-slate-700 font-bold text-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                          >
                            <span>Mở hồ sơ</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Card 3-Column Metrics */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 text-xs">
                          {/* Class / Cohort */}
                          <div className="p-3.5 space-y-1">
                            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Lớp / Đợt học</div>
                            <div className="font-bold text-slate-800">
                              {r.batchCohort || <span className="text-slate-400 font-normal">Chưa xếp lớp</span>}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Đăng ký: {day(r.createdAt)} · PIC: <span className="font-semibold text-slate-700">{r.pic || 'Chưa gán'}</span>
                            </div>
                          </div>

                          {/* Tuition */}
                          <div className="p-3.5 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Học phí</span>
                              <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold border ${payStatus.tone}`}>
                                {payStatus.text}
                              </span>
                            </div>
                            <div className="flex items-baseline justify-between gap-2 font-mono">
                              <span className="font-bold text-slate-900">{vnd(r.totalPaidAmount)}</span>
                              <span className="text-[11px] text-slate-400">/ {vnd(r.amount)}</span>
                            </div>
                            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${r.status === 'paid' ? 'bg-emerald-500' : 'bg-amber-500'}`}
                                style={{ width: `${payPct}%` }}
                              />
                            </div>
                          </div>

                          {/* LMS / Training */}
                          <div className="p-3.5 space-y-1.5">
                            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Học tập (LMS)</div>
                            <div className="font-bold text-slate-800 flex items-center justify-between gap-2">
                              <span className="truncate">
                                {r.lmsStatus || r.trainingStatus || (r.learningAccess ? 'Được vào học' : <span className="text-slate-400 font-normal">Chưa kích hoạt</span>)}
                              </span>
                              {r.progress !== null && r.progress !== undefined && (
                                <span className="font-mono text-[#0073C1] shrink-0">{r.progress}%</span>
                              )}
                            </div>
                            {r.progress !== null && r.progress !== undefined ? (
                              <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                                <div className="h-full bg-[#0073C1] rounded-full" style={{ width: `${r.progress}%` }} />
                              </div>
                            ) : (
                              <div className="text-[11px] text-slate-400">
                                {r.learningAccess ? 'Tài khoản Moodle đã mở' : 'Chưa mở quyền truy cập'}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ---------------- TAB 2: DETAILS & CV ---------------- */}
          {tab === 'details' && (
            <div className="space-y-4">
              {/* Quick Section Navigation & Missing-Field Filter */}
              <div className="bg-white rounded-2xl border border-slate-200/90 px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 shadow-2xs text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { id: 'sec-cv', label: 'CV', badge: learner.hasCv ? 'Đã có' : 'Trống' },
                    { id: 'sec-personal', label: 'Cá nhân', badge: `${personalFilled}/${PERSONAL.length}` },
                    { id: 'sec-education', label: 'Học vấn', badge: `${educationFilled}/${EDUCATION.length}` },
                    { id: 'sec-career', label: 'Nghề nghiệp', badge: `${careerFilled}/${CAREER.length}` },
                    { id: 'sec-note', label: 'Ghi chú' }
                  ].map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                      className="px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-[#0073C1] border border-slate-200/80 font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <span>{s.label}</span>
                      {s.badge && <span className="text-[10px] font-bold text-slate-400">{s.badge}</span>}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={onlyEmpty}
                    onChange={(e) => setOnlyEmpty(e.target.checked)}
                    className="rounded border-slate-300 text-[#0073C1] focus:ring-[#0073C1]"
                  />
                  <span>Chỉ hiện mục còn trống</span>
                </label>
              </div>

              {/* CV Upload & Parsed Preview */}
              <div id="sec-cv" className="scroll-mt-20">
                <LearnerCvBox
                  learnerId={learner.id}
                  hasCv={learner.hasCv}
                  canEdit={canEdit}
                  current={learner as unknown as Record<string, unknown>}
                  details={learner.cvDetails || {}}
                  onSaved={async () => {
                    await load();
                    onLearnerUpdated?.();
                  }}
                />
              </div>

              {/* Section 1: Personal & Identity */}
              <section id="sec-personal" className="scroll-mt-20 bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-2xs">
                <div className="px-5 py-3.5 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#0073C1] flex items-center justify-center">
                      <User className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-slate-900">Thông tin cá nhân & Định danh</h3>
                      <p className="text-[11px] text-slate-500">Đồng bộ tự động tới mọi đăng ký CRM, danh sách lớp và Moodle</p>
                    </div>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-xs font-bold text-slate-600">
                    {personalFilled}/{PERSONAL.length}
                  </span>
                </div>

                <div className="p-5 space-y-5">
                  {/* Sub-group A: Primary Contact */}
                  {PERSONAL_CONTACT.some((f) => !onlyEmpty || !(form[f.key as string] || '').trim() || dirtyKeys.includes(f.key as string)) && (
                    <div className="space-y-2.5">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Liên hệ chính</div>
                      <div className="grid grid-cols-1 sm:grid-cols-6 gap-3.5">{PERSONAL_CONTACT.map(renderField)}</div>
                    </div>
                  )}

                  {/* Sub-group B: Identity */}
                  {PERSONAL_IDENTITY.some((f) => !onlyEmpty || !(form[f.key as string] || '').trim() || dirtyKeys.includes(f.key as string)) && (
                    <div className="space-y-2.5 pt-4 border-t border-slate-100 first:border-0 first:pt-0">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Thông tin cơ bản</div>
                      <div className="grid grid-cols-1 sm:grid-cols-6 gap-3.5">{PERSONAL_IDENTITY.map(renderField)}</div>
                    </div>
                  )}

                  {/* Sub-group C: Citizen ID & Address */}
                  {PERSONAL_LEGAL.some((f) => !onlyEmpty || !(form[f.key as string] || '').trim() || dirtyKeys.includes(f.key as string)) && (
                    <div className="space-y-2.5 pt-4 border-t border-slate-100 first:border-0 first:pt-0">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">CCCD & Địa chỉ</div>
                      <div className="grid grid-cols-1 sm:grid-cols-6 gap-3.5">{PERSONAL_LEGAL.map(renderField)}</div>
                    </div>
                  )}

                  {onlyEmpty && personalFilled === PERSONAL.length && !PERSONAL.some((f) => dirtyKeys.includes(f.key as string)) && (
                    <p className="text-xs text-emerald-700 font-semibold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" /> Đã điền đủ toàn bộ thông tin cá nhân.
                    </p>
                  )}
                </div>
              </section>

              {/* Section 2: Education & Emergency Contact */}
              <section id="sec-education" className="scroll-mt-20 bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-2xs">
                <div className="px-5 py-3.5 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                      <GraduationCap className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-slate-900">Học vấn & Người liên hệ</h3>
                      <p className="text-[11px] text-slate-500">Trình độ đào tạo và đầu mối liên hệ khi cần</p>
                    </div>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-xs font-bold text-slate-600">
                    {educationFilled}/{EDUCATION.length}
                  </span>
                </div>

                <div className="p-5 space-y-5">
                  {EDU_SCHOOL.some((f) => !onlyEmpty || !(form[f.key as string] || '').trim() || dirtyKeys.includes(f.key as string)) && (
                    <div className="space-y-2.5">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Quá trình học vấn</div>
                      <div className="grid grid-cols-1 sm:grid-cols-6 gap-3.5">{EDU_SCHOOL.map(renderField)}</div>
                    </div>
                  )}

                  {EDU_EMERGENCY.some((f) => !onlyEmpty || !(form[f.key as string] || '').trim() || dirtyKeys.includes(f.key as string)) && (
                    <div className="space-y-2.5 pt-4 border-t border-slate-100 first:border-0 first:pt-0">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Người liên hệ khẩn cấp</div>
                      <div className="grid grid-cols-1 sm:grid-cols-6 gap-3.5">{EDU_EMERGENCY.map(renderField)}</div>
                    </div>
                  )}

                  {onlyEmpty && educationFilled === EDUCATION.length && !EDUCATION.some((f) => dirtyKeys.includes(f.key as string)) && (
                    <p className="text-xs text-emerald-700 font-semibold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" /> Đã điền đủ thông tin học vấn & người liên hệ.
                    </p>
                  )}
                </div>
              </section>

              {/* Section 3: Career & Experience */}
              <section id="sec-career" className="scroll-mt-20 bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-2xs">
                <div className="px-5 py-3.5 bg-slate-50/70 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                      <Briefcase className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="font-bold text-sm text-slate-900">Định hướng nghề nghiệp & Kinh nghiệm</h3>
                      <p className="text-[11px] text-slate-500">Phục vụ tư vấn lộ trình và giới thiệu việc làm ngân hàng</p>
                    </div>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-xs font-bold text-slate-600">
                    {careerFilled}/{CAREER.length}
                  </span>
                </div>

                <div className="p-5 space-y-5">
                  {CAREER_GOALS.some((f) => !onlyEmpty || !(form[f.key as string] || '').trim() || dirtyKeys.includes(f.key as string)) && (
                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-3.5">{CAREER_GOALS.map(renderField)}</div>
                  )}

                  {CAREER_DETAILS.some((f) => !onlyEmpty || !(form[f.key as string] || '').trim() || dirtyKeys.includes(f.key as string)) && (
                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-3.5 pt-4 border-t border-slate-100 first:border-0 first:pt-0">
                      {CAREER_DETAILS.map(renderField)}
                    </div>
                  )}

                  {onlyEmpty && careerFilled === CAREER.length && !CAREER.some((f) => dirtyKeys.includes(f.key as string)) && (
                    <p className="text-xs text-emerald-700 font-semibold flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" /> Đã điền đủ thông tin định hướng & kinh nghiệm.
                    </p>
                  )}
                </div>
              </section>

              {/* Section 4: Internal Note */}
              <section id="sec-note" className="scroll-mt-20 bg-white rounded-2xl border border-slate-200/90 overflow-hidden shadow-2xs">
                <div className="px-5 py-3.5 bg-amber-50/60 border-b border-amber-100 flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-amber-100/80 text-amber-700 flex items-center justify-center">
                    <StickyNote className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-sm text-slate-900">Ghi chú nội bộ về học viên</h3>
                    <p className="text-[11px] text-slate-500">Chỉ hiển thị cho nhân sự nội bộ TWings</p>
                  </div>
                </div>
                <div className="p-5">
                  <textarea
                    ref={noteRef}
                    disabled={!canEdit}
                    rows={3}
                    placeholder="Ghi chú nội bộ về nhu cầu, hoàn cảnh, lưu ý khi chăm sóc học viên…"
                    value={form.note || ''}
                    onChange={(e) => setForm({ ...form, note: e.target.value })}
                    className={`w-full px-3 py-2.5 text-sm border rounded-xl transition-colors focus:outline-none focus:border-[#0073C1] focus:ring-2 focus:ring-[#0073C1]/15 disabled:bg-slate-50 ${
                      dirtyKeys.includes('note') ? 'border-amber-400 bg-amber-50/40' : 'border-slate-200 bg-white'
                    }`}
                  />
                </div>
              </section>

              {/* Sticky Unsaved Changes Bar */}
              {canEdit && (dirtyCount > 0 || saved) && (
                <div className="sticky bottom-4 z-20 bg-slate-900 text-white rounded-2xl px-4 py-3 shadow-xl flex flex-wrap items-center justify-between gap-3 border border-slate-700/80">
                  <div className="flex items-center gap-2.5 text-xs">
                    {saved && dirtyCount === 0 ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span className="font-bold text-emerald-300">Đã lưu và đồng bộ thông tin học viên!</span>
                      </>
                    ) : (
                      <>
                        <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                        <span>
                          Bạn có <strong>{dirtyCount} thay đổi</strong> chưa lưu (nhấn <kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-[10px]">Ctrl+S</kbd> để lưu nhanh)
                        </span>
                      </>
                    )}
                  </div>
                  {dirtyCount > 0 && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={resetForm}
                        disabled={saving}
                        className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Hoàn tác
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={save}
                        className="px-4 py-1.5 rounded-xl bg-[#0073C1] hover:bg-[#2C93E8] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        <span>{saving ? 'Đang lưu…' : 'Lưu thay đổi'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ---------------- TAB 3: HISTORY & EMAIL TIMELINE ---------------- */}
          {tab === 'history' && (
            <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-4 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['all', `Tất cả (${learner.history.length})`],
                      ['email', `Email đã gửi (${emailCount})`],
                      ['activity', `Hoạt động (${activityCount})`]
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setHistoryFilter(k)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                        historyFilter === k
                          ? 'bg-[#0073C1] text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="relative flex-1 min-w-[200px] max-w-xs">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Tìm trong nhật ký…"
                    className="w-full pl-8 pr-7 py-1.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-[#0073C1]"
                  />
                  {historySearch && (
                    <button
                      type="button"
                      onClick={() => setHistorySearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {shownHistory.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  {historySearch
                    ? 'Không tìm thấy mục nhật ký nào khớp từ khóa.'
                    : historyFilter === 'email'
                    ? 'Chưa có email nào gửi tới học viên.'
                    : 'Chưa có hoạt động nào được ghi nhận.'}
                </div>
              ) : (
                <div className="relative pl-6 space-y-4 before:content-[''] before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-px before:bg-slate-200">
                  {shownHistory.map((h) => {
                    const iconMeta = h.email
                      ? { icon: Mail, tone: 'bg-blue-50 text-[#0073C1] border-blue-200' }
                      : h.type === 'call'
                      ? { icon: PhoneCall, tone: 'bg-emerald-50 text-emerald-600 border-emerald-200' }
                      : h.type === 'payment'
                      ? { icon: CreditCard, tone: 'bg-teal-50 text-teal-600 border-teal-200' }
                      : h.type === 'zalo'
                      ? { icon: MessageCircle, tone: 'bg-sky-50 text-sky-600 border-sky-200' }
                      : { icon: Clock, tone: 'bg-slate-100 text-slate-500 border-slate-200' };
                    const NodeIcon = iconMeta.icon;

                    return (
                      <div key={h.id} className="relative">
                        <span
                          className={`absolute -left-6 top-0.5 w-6 h-6 rounded-full border flex items-center justify-center ${iconMeta.tone}`}
                        >
                          <NodeIcon className="w-3 h-3" />
                        </span>

                        <div className="rounded-xl border border-slate-100 bg-slate-50/50 hover:bg-slate-50 p-3.5 transition-colors space-y-1.5">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <span className="font-bold text-xs text-slate-900 leading-snug">{h.title}</span>
                            <span className="text-[11px] text-slate-400 shrink-0" title={new Date(h.timestamp).toLocaleString('vi-VN')}>
                              {new Date(h.timestamp).toLocaleString('vi-VN', {
                                hour: '2-digit',
                                minute: '2-digit',
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric'
                              })}
                            </span>
                          </div>

                          {h.content && (
                            <p className="text-xs text-slate-600 whitespace-pre-line leading-relaxed">{h.content}</p>
                          )}

                          {h.email && (
                            <div className="flex flex-wrap items-center gap-2 pt-1">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                                  EMAIL_STATUS_TONE[h.email.status] || 'bg-slate-50 text-slate-600 border-slate-200'
                                }`}
                              >
                                {EMAIL_STATUS_LABELS[h.email.status] || h.email.statusLabel}
                              </span>
                              {h.email.openedAt && (
                                <span className="text-[11px] text-emerald-700">
                                  Đã mở lúc {new Date(h.email.openedAt).toLocaleString('vi-VN')}
                                </span>
                              )}
                              {h.email.templateName && (
                                <span className="text-[11px] text-slate-500">Mẫu: {h.email.templateName}</span>
                              )}
                              {h.email.error && <span className="text-[11px] text-red-600">{h.email.error}</span>}
                              <button
                                type="button"
                                onClick={() => openEmail(h.email!.logId)}
                                className="ml-auto text-xs font-bold text-[#0073C1] hover:underline cursor-pointer"
                              >
                                Xem nội dung thư →
                              </button>
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-slate-400">
                            <span>{h.actor || 'Hệ thống'}</span>
                            {h.orderId && (
                              <>
                                <span>·</span>
                                <button
                                  type="button"
                                  onClick={() => openReg(h.orderId!)}
                                  className="text-slate-600 hover:text-[#0073C1] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <span>{h.courseTitle || h.orderCode}</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ---------------- TAB 4: APPOINTMENTS & PLACEMENTS ---------------- */}
          {tab === 'meetings' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Appointments */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 text-[#0073C1]" />
                    <span>Lịch hẹn tư vấn</span>
                  </h3>
                  <span className="text-xs font-bold text-slate-400">{learner.appointments.length}</span>
                </div>

                {learner.appointments.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">Chưa có lịch hẹn tư vấn nào.</p>
                ) : (
                  <div className="space-y-2.5">
                    {learner.appointments.map((a) => {
                      const isUpcoming = new Date(a.startsAt).getTime() >= nowTs;
                      return (
                        <div
                          key={a.id}
                          className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                            isUpcoming ? 'bg-blue-50/50 border-blue-200' : 'bg-slate-50/50 border-slate-100'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900 flex items-center gap-1.5">
                              <Calendar className="w-3.5 h-3.5 text-[#0073C1]" />
                              {new Date(a.startsAt).toLocaleString('vi-VN', {
                                hour: '2-digit',
                                minute: '2-digit',
                                day: '2-digit',
                                month: '2-digit',
                                year: 'numeric'
                              })}
                            </span>
                            {isUpcoming && (
                              <span className="px-2 py-0.5 rounded-full bg-[#0073C1] text-white text-[10px] font-bold">
                                Sắp tới
                              </span>
                            )}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-semibold text-slate-700 text-[11px]">
                              {a.channel}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 text-[11px]">
                              {a.status}
                            </span>
                          </div>
                          {(a.staffName || a.note) && (
                            <div className="text-slate-600 leading-relaxed">
                              {[a.staffName && `NV: ${a.staffName}`, a.note].filter(Boolean).join(' · ')}
                            </div>
                          )}
                          {a.orderId && (
                            <button
                              type="button"
                              onClick={() => openReg(a.orderId)}
                              className="text-[11px] font-bold text-[#0073C1] hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              Mở đăng ký liên quan <ExternalLink className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Placements */}
              <div className="bg-white rounded-2xl border border-slate-200/90 p-5 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                    <Briefcase className="w-4 h-4 text-emerald-600" />
                    <span>Giới thiệu việc làm</span>
                  </h3>
                  <span className="text-xs font-bold text-slate-400">{learner.placements.length}</span>
                </div>

                {learner.placements.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">Chưa có thông tin giới thiệu việc làm.</p>
                ) : (
                  <div className="space-y-2.5">
                    {learner.placements.map((p) => (
                      <div key={p.id} className="p-3.5 rounded-xl border border-slate-100 bg-slate-50/50 text-xs space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{p.employer}</span>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10px] shrink-0">
                            {p.stage}
                          </span>
                        </div>
                        {p.jobTitle && <div className="text-slate-700 font-medium">{p.jobTitle}</div>}
                        {p.startDate && <div className="text-slate-500">Ngày bắt đầu: {day(p.startDate)}</div>}
                        {p.orderId && (
                          <button
                            type="button"
                            onClick={() => openReg(p.orderId)}
                            className="text-[11px] font-bold text-[#0073C1] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            Mở đăng ký liên quan <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ================================================================= */}
        {/* RIGHT: SMART CONTEXT SIDEBAR (ALWAYS VISIBLE ON DESKTOP)          */}
        {/* ================================================================= */}
        <aside className="xl:col-span-4 space-y-4">
          {/* Card 1: Owner & Quick Contact */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3.5 shadow-2xs">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <UserCheck className="w-4 h-4 text-[#0073C1]" />
              <span>Phụ trách & Liên hệ nhanh</span>
            </div>

            <label className="block space-y-1.5">
              <span className="text-[11px] font-semibold text-slate-500">Tư vấn viên phụ trách</span>
              <select
                disabled={!canAssign}
                value={learner.owner || ''}
                onChange={(e) => changeOwner(e.target.value)}
                className="w-full px-3 py-2 text-xs font-bold border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-[#0073C1] disabled:bg-slate-50 disabled:text-slate-500"
              >
                <option value="">Chưa phân công</option>
                {learner.owner && !consultants.some((c) => c.id === learner.owner) && (
                  <option value={learner.owner}>{learner.ownerName || 'Nhân viên khác'}</option>
                )}
                {consultants.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-3 gap-2 pt-1">
              {learner.phone ? (
                <a
                  href={`tel:${learner.phone}`}
                  className="flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs transition-colors"
                >
                  <Phone className="w-4 h-4" />
                  <span>Gọi điện</span>
                </a>
              ) : (
                <div className="flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-xl bg-slate-50 text-slate-300 font-bold text-xs">
                  <Phone className="w-4 h-4" />
                  <span>Gọi điện</span>
                </div>
              )}

              {phoneClean ? (
                <a
                  href={`https://zalo.me/${phoneClean}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-[#0068FF] font-bold text-xs transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>Zalo</span>
                </a>
              ) : (
                <div className="flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-xl bg-slate-50 text-slate-300 font-bold text-xs">
                  <MessageCircle className="w-4 h-4" />
                  <span>Zalo</span>
                </div>
              )}

              {learner.email ? (
                <a
                  href={`mailto:${learner.email}`}
                  className="flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs transition-colors"
                >
                  <Mail className="w-4 h-4" />
                  <span>Email</span>
                </a>
              ) : (
                <div className="flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-xl bg-slate-50 text-slate-300 font-bold text-xs">
                  <Mail className="w-4 h-4" />
                  <span>Email</span>
                </div>
              )}
            </div>
          </div>

          {/* Card 2: Smart Snapshot */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900">Tóm tắt hồ sơ</span>
              <button
                type="button"
                onClick={() => setTab('details')}
                className="text-[11px] font-bold text-[#0073C1] hover:underline cursor-pointer"
              >
                Chỉnh sửa
              </button>
            </div>

            <dl className="space-y-2 text-xs">
              {[
                ['Trường / Ngành', [learner.university, learner.major].filter(Boolean).join(' · ')],
                ['Trình độ / Tốt nghiệp', [learner.educationLevel, learner.graduationYear].filter(Boolean).join(' · ')],
                ['Ngày sinh / Giới tính', [learner.birthDate && day(learner.birthDate), learner.gender].filter(Boolean).join(' · ')],
                ['Khu vực', learner.area],
                ['Vị trí mong muốn', learner.desiredPosition],
                ['Thu nhập mong muốn', learner.expectedSalary]
              ].map(([label, val]) => (
                <div key={label} className="flex items-start justify-between gap-3 py-1 border-b border-slate-100 last:border-0">
                  <dt className="text-slate-500 shrink-0">{label}</dt>
                  <dd className="text-right font-semibold text-slate-800 break-words">
                    {val || <span className="text-slate-300 font-normal">Chưa cập nhật</span>}
                  </dd>
                </div>
              ))}
            </dl>

            {/* CV Quick Action */}
            <div className="pt-1">
              {learner.hasCv ? (
                <div className="flex items-center gap-2">
                  <a
                    href={`${API_ROOT}/staff/learners/${learner.id}/cv/`}
                    className="flex-1 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-800 font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5 text-[#0073C1]" /> Tải CV học viên
                  </a>
                  <button
                    type="button"
                    onClick={() => setTab('details')}
                    className="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 font-bold text-xs cursor-pointer"
                  >
                    Chi tiết
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setTab('details')}
                  className="w-full px-3 py-2 rounded-xl border border-dashed border-slate-300 hover:border-[#0073C1] hover:bg-blue-50/40 text-slate-600 hover:text-[#0073C1] font-bold text-xs inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" /> Tải lên CV để tự điền hồ sơ
                </button>
              )}
            </div>
          </div>

          {/* Card 3: Quick Note */}
          <div className="bg-amber-50/50 rounded-2xl border border-amber-200/80 p-4 space-y-2 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                <StickyNote className="w-3.5 h-3.5 text-amber-600" />
                <span>Ghi chú nội bộ</span>
              </span>
              {canEdit && (
                <button
                  type="button"
                  onClick={jumpToNote}
                  className="text-[11px] font-bold text-amber-800 hover:underline cursor-pointer"
                >
                  {learner.note ? 'Sửa' : 'Thêm'}
                </button>
              )}
            </div>
            {learner.note ? (
              <p className="text-xs text-amber-950/90 whitespace-pre-line leading-relaxed">{learner.note}</p>
            ) : (
              <p className="text-xs text-amber-800/60 italic">Chưa có ghi chú nào cho học viên này.</p>
            )}
          </div>

          {/* Card 4: Upcoming & Recent Activity */}
          <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3 shadow-2xs">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900">Hoạt động gần nhất</span>
              <button
                type="button"
                onClick={() => setTab('history')}
                className="text-[11px] font-bold text-[#0073C1] hover:underline cursor-pointer"
              >
                Xem tất cả
              </button>
            </div>

            {nextAppointment && (
              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 text-xs space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#0073C1]">Lịch hẹn sắp tới</div>
                <div className="font-bold text-slate-900">
                  {new Date(nextAppointment.startsAt).toLocaleString('vi-VN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    day: '2-digit',
                    month: '2-digit'
                  })}{' '}
                  · {nextAppointment.channel}
                </div>
                {nextAppointment.note && <div className="text-slate-600 line-clamp-2">{nextAppointment.note}</div>}
              </div>
            )}

            {learner.history.length === 0 ? (
              <p className="text-xs text-slate-400">Chưa có hoạt động gần đây.</p>
            ) : (
              <div className="space-y-2.5">
                {learner.history.slice(0, 3).map((h) => (
                  <div key={h.id} className="text-xs border-l-2 border-slate-200 pl-2.5 space-y-0.5">
                    <div className="font-semibold text-slate-800 line-clamp-1">{h.title}</div>
                    <div className="text-[11px] text-slate-400 flex items-center justify-between gap-2">
                      <span className="truncate">{h.actor || 'Hệ thống'}</span>
                      <span className="shrink-0">{relativeTime(h.timestamp)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>

      {registering && (
        <RegisterDialog
          learner={learner}
          courses={courses}
          programs={programs}
          onClose={() => setRegistering(false)}
          onCreated={async (orderId) => {
            setRegistering(false);
            await load();
            onLearnerUpdated?.();
            openReg(orderId);
          }}
        />
      )}
      {merging && (
        <MergeDialog
          learner={learner}
          onClose={() => setMerging(false)}
          onMerged={async () => {
            setMerging(false);
            await load();
            onLearnerUpdated?.();
          }}
        />
      )}
      {openedEmail && <CMSEmailDetailModal log={openedEmail} onClose={() => setOpenedEmail(null)} />}
    </div>
  );
};

/** A new registration of this learner: priced, assigned and checked for duplicates by the server. */
const RegisterDialog: React.FC<{
  learner: LearnerDetail;
  courses: Course[];
  programs: ProgramOption[];
  onClose: () => void;
  onCreated?: (orderId: string) => void;
}> = ({
  learner,
  courses,
  programs,
  onClose,
  onCreated
}) => {
  const [courseId, setCourseId] = useState('');
  const lists = useCrmLists();
  const [source, setSource] = useState('Nhập tay');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const registered = new Set(learner.registrations.filter((r) => r.status !== 'cancelled' && r.status !== 'refunded').map((r) => r.courseTitle));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseId) {
      setError('Chọn khóa học.');
      return;
    }
    setSaving(true);
    try {
      const order = await api.post<{ id: string }>('/staff/orders/', {
        learnerId: learner.id,
        customerName: learner.fullName,
        customerPhone: learner.phone,
        customerEmail: learner.email,
        ...itemFields(courseId),
        source,
        consultNeed: note
      });
      if (onCreated) onCreated(order.id);
      else openRegistration(order.id);
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn" onClick={onClose}>
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden text-xs"
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <h3 className="font-bold text-sm text-slate-900">Đăng ký thêm khóa học</h3>
            <p className="text-slate-500 mt-0.5">
              Học viên: <strong className="text-slate-700">{learner.fullName}</strong> ({learner.code})
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer" aria-label="Đóng">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3.5">
          <label className="block">
            <span className="font-semibold text-slate-700 block mb-1.5">Khóa học / chương trình *</span>
            <select
              value={courseId}
              onChange={(e) => setCourseId(e.target.value)}
              className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-[#0073C1] focus:ring-2 focus:ring-[#0073C1]/15"
            >
              <option value="">Chọn khóa học…</option>
              <CatalogOptions
                items={catalogItems(courses, programs, 'sellable').map((i) => (registered.has(i.title) ? { ...i, note: 'đang có đăng ký' } : i))}
              />
            </select>
          </label>
          <label className="block">
            <span className="font-semibold text-slate-700 block mb-1.5">Nguồn đăng ký</span>
            <select
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-xl bg-white focus:outline-none focus:border-[#0073C1] focus:ring-2 focus:ring-[#0073C1]/15"
            >
              {lists.sources.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="font-semibold text-slate-700 block mb-1.5">Nhu cầu tư vấn</span>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ghi chú nhu cầu học, lịch học mong muốn…"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#0073C1] focus:ring-2 focus:ring-[#0073C1]/15"
            />
          </label>
          <p className="text-[11px] text-slate-500 bg-slate-50 rounded-xl px-3 py-2 border border-slate-100">
            Học phí áp dụng theo khóa / đợt đang mở; thông tin cá nhân tự động kế thừa từ hồ sơ học viên.
          </p>
          {error && <p className="text-red-600 font-semibold">{error}</p>}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer">
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-xl bg-[#0073C1] hover:bg-[#005fa3] text-white font-bold disabled:opacity-60 inline-flex items-center gap-1.5 cursor-pointer"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{saving ? 'Đang tạo…' : 'Tạo đăng ký'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};

/** Two records of the same person: the other one's registrations and history join this learner. */
const MergeDialog: React.FC<{ learner: LearnerDetail; onClose: () => void; onMerged: () => void }> = ({ learner, onClose, onMerged }) => {
  const [text, setText] = useState(learner.phone || learner.email || learner.fullName);
  const [rows, setRows] = useState<LearnerRow[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => {
      if (!text.trim()) return setRows([]);
      api
        .get<Paginated<LearnerRow>>(`/staff/learners/?search=${encodeURIComponent(text.trim())}&pageSize=20`)
        .then((res) => setRows(res.results.filter((r) => r.id !== learner.id)))
        .catch((e) => setError(errorText(e)));
    }, 300);
    return () => clearTimeout(t);
  }, [text, learner.id]);

  const merge = async (other: LearnerRow) => {
    if (!window.confirm(`Gộp ${other.fullName} (${other.code}, ${other.registrations} khóa) vào ${learner.fullName} (${learner.code})? Hồ sơ ${other.code} sẽ bị xóa, các đăng ký chuyển sang ${learner.code}.`)) return;
    setBusy(true);
    try {
      await api.post(`/staff/learners/${learner.id}/merge/`, { other: other.id });
      onMerged();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden text-xs">
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
              <GitMerge className="w-4 h-4 text-[#0073C1]" />
              <span>Gộp hồ sơ trùng</span>
            </h3>
            <p className="text-slate-500 mt-0.5">
              Giữ lại hồ sơ <strong className="text-slate-700">{learner.fullName}</strong> ({learner.code}) và chuyển các đăng ký từ hồ sơ kia sang.
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer" aria-label="Đóng">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Tìm theo tên, SĐT, email, mã học viên…"
              className="w-full pl-9 pr-3 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#0073C1] focus:ring-2 focus:ring-[#0073C1]/15"
            />
          </div>
          <div className="max-h-64 overflow-y-auto space-y-1.5">
            {rows.map((r) => (
              <button
                key={r.id}
                type="button"
                disabled={busy}
                onClick={() => merge(r)}
                className="w-full text-left p-3 rounded-xl border border-slate-200 hover:border-[#0073C1] hover:bg-blue-50/40 transition-colors cursor-pointer disabled:opacity-50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">{r.fullName}</span>
                  <span className="font-mono text-[11px] text-slate-500">{r.code}</span>
                </div>
                <div className="text-slate-500 mt-0.5">{[r.phone, r.email, `${r.registrations} khóa`].filter(Boolean).join(' · ')}</div>
              </button>
            ))}
            {rows.length === 0 && <p className="text-slate-500 text-center py-6">Không có hồ sơ khác phù hợp.</p>}
          </div>
          {error && <p className="text-red-600 font-semibold">{error}</p>}
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end">
          <button type="button" onClick={onClose} className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer">
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};
