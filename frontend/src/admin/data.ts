/**
 * Shared data for the staff app: orders (CRM), courses and the homepage document, always from the API.
 * Logic moved from the public App so the CMS no longer depends on the public site's state.
 */
import { useCallback, useEffect, useState } from 'react';
import { api, Paginated } from '../lib/api';
import { CMSSectionsConfig, Course, Order } from '../types';
import { DEFAULT_CMS_SECTIONS } from '../data/coursesData';

const reportError = (err: unknown) =>
  window.alert(err instanceof Error ? err.message : 'Thao tác thất bại, vui lòng thử lại.');

// Fields the server owns or that have their own endpoints: never sent in a PATCH.
const ORDER_READ_ONLY = new Set([
  'id', 'orderCode', 'totalPaidAmount', 'paidAt', 'isDuplicate', 'duplicateKind', 'duplicateMatch', 'duplicateNote', 'duplicateCount', 'createdAt', 'updatedAt',
  'privacyConsentAt', 'privacyConsentVersion', 'timelineActivities', 'followupTasks', 'learnerProfile',
  'responseDueAt', 'firstResponseAt', 'learnerId', 'learnerCode', 'relatedOrders', 'overdueAlertedAt', 'escalatedAt'
]);
// Derived by the server from recorded payments (confirm-payment, bank webhook): never sent in a PATCH.
const PAYMENT_DERIVED = new Set(['status', 'learningAccess', 'refundedAmount', 'paidAt']);

/** Leads for screens that only read a few of them (e-mail previews): the 200 newest. */
export function useOrders(enabled: boolean) {
  const [orders, setOrders] = useState<Order[]>([]);
  const reload = useCallback(async () => {
    const res = await api.get<Paginated<Order>>('/staff/orders/?pageSize=200');
    setOrders(res.results);
  }, []);
  useEffect(() => {
    if (enabled) reload().catch(reportError);
  }, [enabled, reload]);
  return { orders, reload };
}

/** One lead in full (the list leaves out identity documents and bank accounts). */
export const loadOrder = (id: string) => api.get<Order>(`/staff/orders/${id}/`);

export type ManualPaymentMethod = 'cash' | 'transfer' | 'card' | 'other';
export interface ManualPayment {
  amount: number;
  /** Only for a registration without a price: the tuition to collect, entered with the payment. */
  tuition?: number | null;
  method: ManualPaymentMethod;
  note: string;
  /** Recorded toward "Đã đóng 1 phần": a one-payment registration is split (this payment = kỳ 1, the rest = kỳ 2). */
  partPaid?: boolean;
}

/**
 * Consultant or finance: money received outside the bank webhook (cash, a transfer that was not matched),
 * any amount up to the balance (audited on the server). Throws the server's reason when refused (more than
 * the balance, cancelled order...); resolves to the order as now stored.
 */
export async function confirmOrderPayment(id: string, payment: ManualPayment): Promise<Order | null> {
  await api.post(`/staff/orders/${id}/confirm-payment/`, payment);
  return loadOrder(id).catch(() => null);
}

/**
 * Save a lead edited in the CMS against the version it was loaded as: only changed fields are PATCHed
 * (never payment state: payments go through confirmOrderPayment), new activities and follow-ups go to
 * their endpoints. Resolves to the order as stored on the server; failures are reported, not thrown.
 */
export async function saveOrderChanges(previous: Order, updated: Order): Promise<Order> {
  const prev = previous as unknown as Record<string, unknown>;
  const next = updated as unknown as Record<string, unknown>;
  const changed: Record<string, unknown> = {};
  for (const key of Object.keys(next)) {
    if (!ORDER_READ_ONLY.has(key) && !PAYMENT_DERIVED.has(key) && JSON.stringify(next[key]) !== JSON.stringify(prev[key])) changed[key] = next[key];
  }
  const errors: string[] = [];
  const push = (err: unknown) => errors.push(err instanceof Error ? err.message : String(err));
  if (Object.keys(changed).length) await api.patch(`/staff/orders/${updated.id}/`, changed).catch(push);

  const knownActivity = new Set((previous.timelineActivities || []).map((a) => a.id));
  for (const a of updated.timelineActivities || []) {
    if (knownActivity.has(a.id) || a.type === 'payment') continue;
    await api.post(`/staff/orders/${updated.id}/activities/`, { type: a.type, title: a.title, content: a.content }).catch(push);
  }

  const prevTasks = new Map((previous.followupTasks || []).map((t) => [t.id, t]));
  const nextTaskIds = new Set((updated.followupTasks || []).map((t) => t.id));
  for (const task of updated.followupTasks || []) {
    const before = prevTasks.get(task.id);
    const body = {
      title: task.title,
      dueDate: /^\d{4}-\d{2}-\d{2}/.test(task.dueDate) ? task.dueDate.slice(0, 10) : null,
      priority: task.priority,
      isCompleted: task.isCompleted,
      assignedTo: task.assignedTo
    };
    if (!before) await api.post(`/staff/orders/${updated.id}/followups/`, body).catch(push);
    else if (JSON.stringify(before) !== JSON.stringify(task))
      await api.patch(`/staff/orders/${updated.id}/followups/${task.id}/`, body).catch(push);
  }
  for (const taskId of prevTasks.keys()) {
    if (!nextTaskIds.has(taskId)) await api.delete(`/staff/orders/${updated.id}/followups/${taskId}/`).catch(push);
  }

  if (errors.length) reportError(new Error(`Chưa lưu được một phần thay đổi: ${errors.join('; ')}`));
  return loadOrder(updated.id).catch(() => previous);
}

/** Programs (gói khóa) for course pickers: id, title and whether they are on sale. */
export function usePrograms(enabled = true) {
  const [programs, setPrograms] = useState<{ id: string; title: string; isPublished: boolean }[]>([]);
  useEffect(() => {
    if (!enabled) return;
    api
      .get<{ id: string; title: string; isPublished: boolean }[] | Paginated<{ id: string; title: string; isPublished: boolean }>>('/staff/programs/')
      .then((res) => setPrograms((Array.isArray(res) ? res : res.results).map((p) => ({ id: p.id, title: p.title, isPublished: p.isPublished }))))
      .catch(() => setPrograms([]));
  }, [enabled]);
  return programs;
}

export function useCourses(enabled: boolean) {
  const [courses, setCourses] = useState<Course[]>([]);

  const reload = useCallback(async () => {
    const res = await api.get<Paginated<Course> | Course[]>('/staff/courses/?pageSize=200');
    setCourses(Array.isArray(res) ? res : res.results);
  }, []);

  useEffect(() => {
    if (enabled) reload().catch(reportError);
  }, [enabled, reload]);

  const add = async (course: Course): Promise<Course | undefined> => {
    try {
      const saved = await api.post<Course>('/staff/courses/', course);
      setCourses((list) => [saved, ...list]);
      return saved;
    } catch (err) {
      reportError(err);
      return undefined;
    }
  };
  const update = async (course: Course): Promise<Course | undefined> => {
    try {
      const saved = await api.patch<Course>(`/staff/courses/${course.id}/`, course);
      setCourses((list) => list.map((c) => (c.id === saved.id ? saved : c)));
      return saved;
    } catch (err) {
      reportError(err);
      return undefined;
    }
  };
  const remove = async (id: string): Promise<boolean> => {
    try {
      await api.delete(`/staff/courses/${id}/`);
      setCourses((list) => list.filter((c) => c.id !== id));
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  };
  return { courses, reload, add, update, remove };
}

const CLEAN_DEFAULT_CMS_SECTIONS: CMSSectionsConfig = {
  ...DEFAULT_CMS_SECTIONS,
  partners: { ...DEFAULT_CMS_SECTIONS.partners, items: [] },
  instructors: { ...DEFAULT_CMS_SECTIONS.instructors, items: [] },
  gallery: { ...DEFAULT_CMS_SECTIONS.gallery, photos: [] },
  testimonials: {
    enabled: DEFAULT_CMS_SECTIONS.testimonials?.enabled ?? true,
    title: DEFAULT_CMS_SECTIONS.testimonials?.title || 'Cảm nhận của học viên TWings Academy',
    subtitle: DEFAULT_CMS_SECTIONS.testimonials?.subtitle,
    items: [],
  },
};

function mergeCmsSections(raw?: Partial<CMSSectionsConfig>): CMSSectionsConfig {
  if (!raw) return CLEAN_DEFAULT_CMS_SECTIONS;
  return {
    ...CLEAN_DEFAULT_CMS_SECTIONS,
    ...raw,
    partners: {
      ...CLEAN_DEFAULT_CMS_SECTIONS.partners,
      ...raw.partners,
      items: Array.isArray(raw.partners?.items) ? raw.partners.items : [],
    },
    instructors: {
      ...CLEAN_DEFAULT_CMS_SECTIONS.instructors,
      ...raw.instructors,
      items: Array.isArray(raw.instructors?.items) ? raw.instructors.items : [],
    },
    gallery: {
      ...CLEAN_DEFAULT_CMS_SECTIONS.gallery,
      ...raw.gallery,
      photos: Array.isArray(raw.gallery?.photos) ? raw.gallery.photos : [],
    },
    testimonials: {
      ...CLEAN_DEFAULT_CMS_SECTIONS.testimonials,
      ...raw.testimonials,
      enabled: raw.testimonials?.enabled ?? CLEAN_DEFAULT_CMS_SECTIONS.testimonials?.enabled ?? true,
      title: raw.testimonials?.title || CLEAN_DEFAULT_CMS_SECTIONS.testimonials?.title || 'Cảm nhận của học viên TWings Academy',
      items: Array.isArray(raw.testimonials?.items) && raw.testimonials.items.length > 0
        ? raw.testimonials.items
        : (DEFAULT_CMS_SECTIONS.testimonials?.items || []),
    },
  };
}

/** Homepage content, section toggles and homepage partners: the 'homepage_sections' document. */
export function useHomepageSections(enabled: boolean) {
  const [sections, setSections] = useState<CMSSectionsConfig>(CLEAN_DEFAULT_CMS_SECTIONS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    api
      .get<{ data: Partial<CMSSectionsConfig> }>('/staff/site-config/homepage_sections/')
      .then((res) => {
        if (res.data && Object.keys(res.data).length) setSections(mergeCmsSections(res.data));
      })
      .catch(() => undefined)
      .finally(() => setLoaded(true));
  }, [enabled]);

  const update = async (next: CMSSectionsConfig): Promise<boolean> => {
    setSections(next);
    try {
      await api.patch('/staff/site-config/homepage_sections/', { data: next });
      return true;
    } catch (err) {
      reportError(err);
      return false;
    }
  };
  return { sections, update, loaded };
}
