/**
 * Unified Learner & Submission Workspace:
 * Combines the Learner 360° Profile (/app/sales/learners?id=…) and the Registration / Lead Workspace
 * (/app/sales/crm?…&orderId=…) into one cohesive workspace with an instant 2-mode toggle:
 *   - Profile mode    : personal info, CV, KPIs, all registrations, consolidated history
 *   - Submission mode : pipeline stepper, consultation/tasks, tuition/VietQR, LMS, email, placements
 *
 * Supports two display variants so each entry point preserves its working context:
 *   - variant="page"  : full-page inside /app/sales/learners?id=<learnerId>[&orderId=<orderId>]
 *   - variant="modal" : spacious overlay on top of Kanban in /app/sales/crm?…&orderId=<orderId>[&mode=profile]
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Briefcase, ChevronDown, Loader2, Maximize2, Minimize2, User, X } from 'lucide-react';
import { Course, CRMStatus, Order } from '../../types';
import { api } from '../../lib/api';
import { confirmOrderPayment, loadOrder, saveOrderChanges, type ManualPayment } from '../../admin/data';
import { ProgramOption } from '../../admin/catalog';
import { navigate } from '../../admin/router';
import { LeadWorkspace } from './LeadWorkspace';
import { LearnerProfile, type LearnerRegistrationSummary } from '../../admin/pages/LearnersPage';

export type WorkspaceMode = 'profile' | 'submission';

interface UnifiedLearnerWorkspaceProps {
  /** 'page' for /app/sales/learners?id=…; 'modal' for /app/sales/crm overlay on top of Kanban. */
  variant: 'page' | 'modal';
  /** Learner ID (always known on LearnersPage; from order.learnerId on AdmissionsPage). */
  learnerId?: string | null;
  /** Initial order already loaded (AdmissionsPage passes selectedLead). */
  initialOrder?: Order | null;
  /** Initial orderId from URL (?orderId=…) when opening LearnersPage directly in submission mode. */
  initialOrderId?: string | null;
  /** Initial mode: defaults to 'submission' if initialOrder/initialOrderId is set, otherwise 'profile'. */
  initialMode?: WorkspaceMode;
  /** Stage gate hint passed from Kanban drag/click. */
  payForStage?: CRMStatus | null;
  courses: Course[];
  programs: ProgramOption[];
  /** Called when closing modal (variant="modal"). */
  onClose?: () => void;
  /** Called when an order or learner changes (so Kanban/parent list refreshes). */
  onChanged?: () => void;
  /** Called when the active order changes in modal mode (so AdmissionsPage keeps URL ?orderId= in sync). */
  onOrderChange?: (order: Order) => void;
  /** Called when mode changes (so AdmissionsPage can optionally reflect &mode=profile in URL). */
  onModeChange?: (mode: WorkspaceMode) => void;
  /** Custom save handler (AdmissionsPage); falls back to saveOrderChanges. */
  onSaveOrder?: (previous: Order, updated: Order) => Promise<Order>;
  /** Custom payment handler (AdmissionsPage); falls back to confirmOrderPayment. */
  onConfirmPayment?: (orderId: string, payment: ManualPayment) => Promise<Order | null>;
}

const regStatusShort = (status: string) =>
  status === 'paid' ? 'Đã đóng đủ' : status === 'refunded' ? 'Hoàn tiền' : status === 'cancelled' ? 'Đã hủy' : 'Chưa đóng đủ';

export const UnifiedLearnerWorkspace: React.FC<UnifiedLearnerWorkspaceProps> = ({
  variant,
  learnerId: learnerIdProp,
  initialOrder = null,
  initialOrderId = null,
  initialMode,
  payForStage = null,
  courses,
  programs,
  onClose,
  onChanged,
  onOrderChange,
  onModeChange,
  onSaveOrder,
  onConfirmPayment
}) => {
  const effectiveLearnerId = learnerIdProp || initialOrder?.learnerId || null;
  const startOrderId = initialOrder?.id || initialOrderId || '';
  const defaultMode: WorkspaceMode = initialMode || (startOrderId ? 'submission' : 'profile');

  const [mode, setMode] = useState<WorkspaceMode>(defaultMode);
  const [registrations, setRegistrations] = useState<LearnerRegistrationSummary[]>([]);
  const [activeOrderId, setActiveOrderId] = useState<string>(startOrderId);
  const [activeOrder, setActiveOrder] = useState<Order | null>(initialOrder);
  const [loadingOrder, setLoadingOrder] = useState<boolean>(Boolean(startOrderId && !initialOrder));
  const [orderError, setOrderError] = useState<string>('');
  const [profileRefreshKey, setProfileRefreshKey] = useState(0);
  const [orderStale, setOrderStale] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);

  const loadingRef = useRef<string>('');

  // Sync URL on page variant (?id=<learnerId> vs ?id=<learnerId>&orderId=<orderId>)
  useEffect(() => {
    if (variant !== 'page' || !effectiveLearnerId) return;
    const params = new URLSearchParams(window.location.search);
    params.set('id', effectiveLearnerId);
    if (mode === 'submission' && activeOrderId) {
      params.set('orderId', activeOrderId);
    } else {
      params.delete('orderId');
    }
    const next = `${window.location.pathname}?${params.toString()}`;
    if (next !== window.location.pathname + window.location.search) {
      window.history.replaceState(null, '', next);
    }
  }, [variant, effectiveLearnerId, mode, activeOrderId]);

  useEffect(() => {
    onModeChange?.(mode);
  }, [mode, onModeChange]);

  // In modal variant (opened from Kanban), fetch the learner's registrations once so the submission dropdown works.
  useEffect(() => {
    if (variant !== 'modal' || !effectiveLearnerId) return;
    let live = true;
    api
      .get<{ registrations?: LearnerRegistrationSummary[] }>(`/staff/learners/${effectiveLearnerId}/`)
      .then((res) => {
        if (live && Array.isArray(res.registrations)) {
          setRegistrations(res.registrations);
        }
      })
      .catch(() => {
        /* non-blocking: switcher still shows the active order */
      });
    return () => {
      live = false;
    };
  }, [variant, effectiveLearnerId, profileRefreshKey]);

  const fetchOrder = useCallback(
    async (orderId: string) => {
      if (!orderId) return;
      loadingRef.current = orderId;
      setLoadingOrder(true);
      setOrderError('');
      try {
        const fresh = await loadOrder(orderId);
        if (loadingRef.current !== orderId) return;
        setActiveOrder(fresh);
        setActiveOrderId(fresh.id);
        setOrderStale(false);
        onOrderChange?.(fresh);
      } catch (err) {
        if (loadingRef.current !== orderId) return;
        setOrderError(err instanceof Error ? err.message : 'Không tải được hồ sơ đăng ký.');
      } finally {
        if (loadingRef.current === orderId) setLoadingOrder(false);
      }
    },
    [onOrderChange]
  );

  // Load initial order if opened via ?id=...&orderId=...
  useEffect(() => {
    if (startOrderId && (!activeOrder || activeOrder.id !== startOrderId)) {
      fetchOrder(startOrderId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startOrderId]);

  // Esc closes the modal when in profile mode (LeadWorkspace already handles Esc in submission mode).
  useEffect(() => {
    if (variant !== 'modal' || mode !== 'profile' || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [variant, mode, onClose]);

  const openSubmission = useCallback(
    (orderId?: string) => {
      const targetId = orderId || activeOrderId || registrations[0]?.id || '';
      if (!targetId) return;
      setMode('submission');
      if (!activeOrder || activeOrder.id !== targetId || orderStale) {
        fetchOrder(targetId);
      }
    },
    [activeOrder, activeOrderId, fetchOrder, orderStale, registrations]
  );

  const openProfile = useCallback(() => {
    if (!effectiveLearnerId) return;
    setMode('profile');
  }, [effectiveLearnerId]);

  const handleOrderMutated = useCallback(() => {
    setProfileRefreshKey((k) => k + 1);
    onChanged?.();
  }, [onChanged]);

  const handleLearnerUpdated = useCallback(() => {
    setOrderStale(true);
    onChanged?.();
  }, [onChanged]);

  const handleOrderDeleted = useCallback(() => {
    setProfileRefreshKey((k) => k + 1);
    onChanged?.();
    if (variant === 'modal') {
      onClose?.();
    } else {
      setActiveOrder(null);
      setActiveOrderId('');
      setMode('profile');
    }
  }, [onChanged, onClose, variant]);

  // Build list of selectable submissions (from learner registrations, ensuring current order is always included).
  const submissionOptions: { id: string; label: string; courseTitle: string; orderCode: string; status: string }[] = React.useMemo(() => {
    const items = registrations.map((r) => ({
      id: r.id,
      courseTitle: r.courseTitle || 'Chưa chọn khóa',
      orderCode: r.orderCode,
      status: r.status,
      label: `${r.courseTitle || 'Chưa chọn khóa'} (${r.orderCode} · ${regStatusShort(r.status)})`
    }));
    if (activeOrder && !items.some((i) => i.id === activeOrder.id)) {
      items.unshift({
        id: activeOrder.id,
        courseTitle: activeOrder.courseTitle || 'Chưa chọn khóa',
        orderCode: activeOrder.orderCode,
        status: activeOrder.status,
        label: `${activeOrder.courseTitle || 'Chưa chọn khóa'} (${activeOrder.orderCode} · ${regStatusShort(activeOrder.status)})`
      });
    }
    return items;
  }, [registrations, activeOrder]);

  const canOpenSubmission = submissionOptions.length > 0;
  const selectedSubId = activeOrderId || submissionOptions[0]?.id || '';

  // Compact segmented Mode Switcher rendered identically in both Profile & Submission headers.
  const modeSwitcher = (
    <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        {variant === 'page' && mode === 'submission' && (
          <button
            type="button"
            onClick={() => navigate('/sales/learners')}
            className="inline-flex items-center gap-1.5 font-semibold text-slate-600 hover:text-[#0073C1] transition-colors cursor-pointer mr-1"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Danh sách học viên</span>
          </button>
        )}

        {/* Segmented 2-Mode Toggle */}
        <div
          className="inline-flex items-center bg-slate-200/75 p-0.5 rounded-xl border border-slate-200/80"
          role="tablist"
          aria-label="Chế độ xem hồ sơ"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'profile'}
            disabled={!effectiveLearnerId}
            onClick={openProfile}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer disabled:opacity-40 ${
              mode === 'profile'
                ? 'bg-white text-[#0073C1] shadow-2xs ring-1 ring-slate-200/60'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>Hồ sơ học viên</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === 'submission'}
            disabled={!canOpenSubmission}
            onClick={() => openSubmission(selectedSubId)}
            title={canOpenSubmission ? 'Chuyển sang chế độ quản lý đăng ký (giai đoạn, học phí, LMS)' : 'Học viên chưa có đăng ký khóa học nào'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              mode === 'submission'
                ? 'bg-white text-[#0073C1] shadow-2xs ring-1 ring-slate-200/60'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5" />
            <span>Đăng ký khóa học</span>
            {submissionOptions.length > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded-md text-[10px] font-bold ${
                  mode === 'submission' ? 'bg-blue-50 text-[#0073C1]' : 'bg-slate-300/60 text-slate-700'
                }`}
              >
                {submissionOptions.length}
              </span>
            )}
          </button>
        </div>

        {/* Submission Selector Dropdown (shown when learner has at least 1 registration) */}
        {submissionOptions.length > 1 && (
          <div className="relative inline-flex items-center max-w-[280px] sm:max-w-[340px]">
            <select
              aria-label="Chọn đăng ký khóa học"
              value={selectedSubId}
              onChange={(e) => openSubmission(e.target.value)}
              className="appearance-none w-full pl-2.5 pr-7 py-1.5 rounded-xl border border-slate-200 bg-white hover:border-blue-300 text-slate-800 font-semibold text-xs truncate focus:outline-none focus:border-[#0073C1] cursor-pointer"
            >
              {submissionOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute right-2" />
          </div>
        )}

        {submissionOptions.length === 1 && mode === 'profile' && (
          <button
            type="button"
            onClick={() => openSubmission(submissionOptions[0].id)}
            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50/80 hover:bg-blue-100/80 text-[#0073C1] border border-blue-200/70 font-semibold transition-colors cursor-pointer max-w-[260px]"
            title="Mở đăng ký khóa học này"
          >
            <span className="truncate">{submissionOptions[0].courseTitle}</span>
            <span className="font-mono text-[10px] opacity-80 shrink-0">{submissionOptions[0].orderCode}</span>
          </button>
        )}
      </div>

      {/* Modal window controls when Profile mode is open inside CRM modal */}
      {variant === 'modal' && mode === 'profile' && onClose && (
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setIsFullScreen((v) => !v)}
            className="p-1.5 text-slate-500 hover:text-slate-800 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer hidden sm:flex items-center justify-center"
            title={isFullScreen ? 'Thu nhỏ giao diện' : 'Mở rộng toàn màn hình'}
          >
            {isFullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer"
            title="Đóng cửa sổ (Esc)"
            aria-label="Đóng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );

  // ---------------- SUBMISSION MODE ----------------
  if (mode === 'submission') {
    if (loadingOrder || (!activeOrder && !orderError)) {
      const loader = (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="px-4 sm:px-6 py-2.5 bg-slate-50/90 border-b border-slate-200/80">{modeSwitcher}</div>
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-[#0073C1]" />
            <span>Đang tải hồ sơ đăng ký…</span>
          </div>
        </div>
      );
      return variant === 'modal' ? (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="max-w-3xl w-full">{loader}</div>
        </div>
      ) : (
        loader
      );
    }

    if (orderError || !activeOrder) {
      return (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
          <div className="px-4 sm:px-6 py-2.5 bg-slate-50/90 border-b border-slate-200/80">{modeSwitcher}</div>
          <div className="p-6 text-sm text-red-600 space-y-2">
            <div>{orderError || 'Không tìm thấy đăng ký khóa học.'}</div>
            {effectiveLearnerId && (
              <button
                type="button"
                onClick={openProfile}
                className="px-3 py-1.5 rounded-xl bg-[#0073C1] text-white text-xs font-bold cursor-pointer"
              >
                Quay về Hồ sơ học viên
              </button>
            )}
          </div>
        </div>
      );
    }

    return (
      <LeadWorkspace
        key={activeOrder.id}
        order={activeOrder}
        embedded={variant === 'page'}
        modeSwitcher={modeSwitcher}
        payForStage={payForStage}
        courses={courses}
        programs={programs}
        onClose={() => {
          if (variant === 'modal') onClose?.();
          else openProfile();
        }}
        onOpenLearnerProfile={effectiveLearnerId ? openProfile : undefined}
        onOpenOrder={(id) => openSubmission(id)}
        onChanged={handleOrderMutated}
        onDeleted={handleOrderDeleted}
        onSave={async (previous, updated) => {
          const fresh = onSaveOrder ? await onSaveOrder(previous, updated) : await saveOrderChanges(previous, updated);
          setActiveOrder(fresh);
          handleOrderMutated();
          return fresh;
        }}
        onConfirmPayment={async (payment) => {
          const fresh = onConfirmPayment
            ? await onConfirmPayment(activeOrder.id, payment)
            : await confirmOrderPayment(activeOrder.id, payment);
          if (fresh) setActiveOrder(fresh);
          handleOrderMutated();
          return fresh;
        }}
      />
    );
  }

  // ---------------- PROFILE MODE ----------------
  if (!effectiveLearnerId) return null;

  const profileNode = (
    <LearnerProfile
      key={`${effectiveLearnerId}-${profileRefreshKey}`}
      id={effectiveLearnerId}
      courses={courses}
      embedded={variant === 'modal'}
      modeSwitcher={modeSwitcher}
      onOpenSubmission={(orderId) => openSubmission(orderId)}
      onRegistrationsLoaded={(regs) => setRegistrations(regs)}
      onLearnerUpdated={handleLearnerUpdated}
      onDeleted={() => {
        onChanged?.();
        if (variant === 'modal') onClose?.();
        else navigate('/sales/learners');
      }}
    />
  );

  if (variant === 'modal') {
    return (
      <div
        className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-0 sm:p-4 animate-fadeIn overflow-hidden"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className={`bg-slate-100 border border-slate-200/80 overflow-hidden flex flex-col transition-all duration-200 ${
            isFullScreen
              ? 'w-full h-full rounded-none shadow-2xl'
              : 'max-w-7xl w-full h-full sm:h-[94vh] rounded-none sm:rounded-2xl shadow-2xl'
          }`}
        >
          <div className="flex-1 overflow-y-auto p-4 sm:p-5">{profileNode}</div>
        </div>
      </div>
    );
  }

  return profileNode;
};

