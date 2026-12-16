import { api, apiFetch, Paginated } from '../lib/api';

export interface AudienceList {
  id: string;
  name: string;
  slug: string;
  description: string;
  source: string;
  contactCount: number;
  subscribedCount: number;
  createdAt: string;
}

export interface ContactTag {
  id: string;
  name: string;
  slug: string;
  color: string;
  contactCount: number;
}

export interface MarketingContact {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  area: string;
  university: string;
  major: string;
  graduationYear: string;
  organization: string;
  jobTitle: string;
  source: string;
  note: string;
  status: 'subscribed' | 'unsubscribed' | 'bounced' | 'complained';
  unsubscribedAt: string | null;
  unsubscribeReason: string;
  learner: string | null;
  learnerCode: string;
  lists: AudienceList[];
  tags: ContactTag[];
  lastSentAt: string | null;
  lastOpenedAt: string | null;
  lastClickedAt: string | null;
  openCount: number;
  clickCount: number;
  engagementScore: number;
  createdAt: string;
}

export interface ImportPreviewResult {
  ok: boolean;
  detail?: string;
  headers: string[];
  mapping?: Record<string, string>;
  totalRows?: number;
  validCount?: number;
  newCount?: number;
  existingCount?: number;
  suppressedCount?: number;
  duplicateInFile?: number;
  invalidCount?: number;
  invalidSamples?: { row: number; email: string; reason: string }[];
  sampleRows?: Record<string, string>[];
}

export interface ImportBatch {
  id: string;
  fileName: string;
  targetList: string | null;
  targetListName: string;
  defaultTagNames: string[];
  totalRows: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  invalidCount: number;
  uploadedByName: string;
  createdAt: string;
}

export interface MarketingTemplate {
  id: string;
  name: string;
  slug: string;
  category: 'admission' | 'promo' | 'event' | 'referral' | 'custom';
  description: string;
  subject: string;
  previewText: string;
  htmlBody: string;
  brand: 'twings' | 'corporate';
  isBuiltin: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EmailCampaign {
  id: string;
  name: string;
  slug: string;
  template: string | null;
  subject: string;
  previewText: string;
  htmlBody: string;
  brand: 'twings' | 'corporate';
  featuredCourseIds: string[];
  targetListIds: string[];
  targetTagIds: string[];
  excludeListIds: string[];
  excludeTagIds: string[];
  excludeEnrolledFeatured: boolean;
  status: 'draft' | 'scheduled' | 'sending' | 'paused' | 'sent' | 'cancelled';
  scheduledAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  throttleSeconds: number;
  totalRecipients: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  openCount: number;
  clickCount: number;
  unsubscribeCount: number;
  estimatedRecipients: number;
  createdAt: string;
  updatedAt: string;
}

export interface CampaignRecipient {
  id: string;
  contact: string;
  email: string;
  fullName: string;
  status: string;
  errorMessage: string;
  sentAt: string | null;
  openedAt: string | null;
  clickedAt: string | null;
  clickCount: number;
  unsubscribedAt: string | null;
}

export interface CampaignReport {
  campaign: EmailCampaign;
  byStatus: Record<string, number>;
  topLinks: { url: string; clicks: number }[];
  recentRecipients: CampaignRecipient[];
}

export const marketingApi = {
  // Lists
  listAudienceLists: () => api.get<AudienceList[]>('/staff/marketing/lists/'),
  createAudienceList: (body: { name: string; description?: string; source?: string }) =>
    api.post<AudienceList>('/staff/marketing/lists/', body),
  deleteAudienceList: (id: string) => api.delete<void>(`/staff/marketing/lists/${id}/`),
  syncLearnersToList: (id: string, body: { scope: 'all' | 'unpaid' | 'enrolled'; tags?: string[] }) =>
    api.post<{ created: number; updated: number }>(`/staff/marketing/lists/${id}/sync-learners/`, body),

  // Tags
  listTags: () => api.get<ContactTag[]>('/staff/marketing/tags/'),
  createTag: (body: { name: string; color?: string }) => api.post<ContactTag>('/staff/marketing/tags/', body),
  deleteTag: (id: string) => api.delete<void>(`/staff/marketing/tags/${id}/`),

  // Contacts
  listContacts: (params: Record<string, string> = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => Boolean(v))).toString();
    return api.get<Paginated<MarketingContact>>(`/staff/marketing/contacts/${qs ? `?${qs}` : ''}`);
  },
  createContact: (body: Partial<MarketingContact> & { listIds?: string[]; tagIds?: string[] }) =>
    api.post<MarketingContact>('/staff/marketing/contacts/', body),
  deleteContact: (id: string) => api.delete<void>(`/staff/marketing/contacts/${id}/`),
  bulkContacts: (body: {
    contactIds: string[];
    action: 'add_tags' | 'add_to_list' | 'unsubscribe' | 'resubscribe';
    tags?: string[];
    listId?: string;
  }) => api.post<{ updated: number }>('/staff/marketing/contacts/bulk/', body),
  promoteToLead: (contactId: string, body: { courseId?: string; note?: string }) =>
    api.post<{ orderId: string; orderCode: string; status: string }>(
      `/staff/marketing/contacts/${contactId}/promote-to-lead/`,
      body
    ),

  // Import Excel/CSV
  previewImport: (file: File, columnMap?: Record<string, string>) => {
    const fd = new FormData();
    fd.append('file', file);
    if (columnMap) fd.append('column_map', JSON.stringify(columnMap));
    return apiFetch<ImportPreviewResult>('/staff/marketing/contacts/import-preview/', {
      method: 'POST',
      body: fd
    });
  },
  commitImport: (opts: {
    file: File;
    targetListId?: string;
    newListName?: string;
    tags?: string;
    source?: string;
    updateExisting?: boolean;
    columnMap?: Record<string, string>;
  }) => {
    const fd = new FormData();
    fd.append('file', opts.file);
    if (opts.targetListId) fd.append('target_list_id', opts.targetListId);
    if (opts.newListName) fd.append('new_list_name', opts.newListName);
    if (opts.tags) fd.append('tags', opts.tags);
    if (opts.source) fd.append('source', opts.source);
    fd.append('update_existing', opts.updateExisting === false ? 'false' : 'true');
    if (opts.columnMap) fd.append('column_map', JSON.stringify(opts.columnMap));
    return apiFetch<ImportBatch>('/staff/marketing/contacts/import-commit/', {
      method: 'POST',
      body: fd
    });
  },

  // Templates
  listTemplates: () => api.get<MarketingTemplate[]>('/staff/marketing/templates/'),
  createTemplate: (body: Partial<MarketingTemplate>) =>
    api.post<MarketingTemplate>('/staff/marketing/templates/', body),
  updateTemplate: (id: string, body: Partial<MarketingTemplate>) =>
    api.patch<MarketingTemplate>(`/staff/marketing/templates/${id}/`, body),
  deleteTemplate: (id: string) => api.delete<void>(`/staff/marketing/templates/${id}/`),
  duplicateTemplate: (id: string) =>
    api.post<MarketingTemplate>(`/staff/marketing/templates/${id}/duplicate/`, {}),
  previewTemplate: (id: string) =>
    api.post<{ subject: string; html: string }>(`/staff/marketing/templates/${id}/preview/`, {}),
  createCampaignFromTemplate: (id: string, name?: string) =>
    api.post<EmailCampaign>(`/staff/marketing/templates/${id}/create-campaign/`, name ? { name } : {}),

  // Campaigns
  listCampaigns: () => api.get<Paginated<EmailCampaign>>('/staff/marketing/campaigns/'),
  createCampaign: (body: Partial<EmailCampaign>) => api.post<EmailCampaign>('/staff/marketing/campaigns/', body),
  updateCampaign: (id: string, body: Partial<EmailCampaign>) =>
    api.patch<EmailCampaign>(`/staff/marketing/campaigns/${id}/`, body),
  deleteCampaign: (id: string) => api.delete<void>(`/staff/marketing/campaigns/${id}/`),
  previewCampaign: (id: string) =>
    api.post<{ subject: string; html: string; estimatedRecipients: number }>(
      `/staff/marketing/campaigns/${id}/preview/`,
      {}
    ),
  testSendCampaign: (id: string, to: string) =>
    api.post<{ status: string; messageId: string | null }>(`/staff/marketing/campaigns/${id}/test-send/`, { to }),
  sendCampaign: (id: string) => api.post<EmailCampaign>(`/staff/marketing/campaigns/${id}/send/`, {}),
  pauseCampaign: (id: string) => api.post<EmailCampaign>(`/staff/marketing/campaigns/${id}/pause/`, {}),
  cancelCampaign: (id: string) => api.post<EmailCampaign>(`/staff/marketing/campaigns/${id}/cancel/`, {}),
  campaignReport: (id: string) => api.get<CampaignReport>(`/staff/marketing/campaigns/${id}/report/`)
};

