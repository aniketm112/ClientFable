import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { industryProfile } from '../../shared/industries'
import type { WorkspaceConfig } from '../../shared/types'
import type {
  Activity,
  Analytics,
  AskResponse,
  Company,
  Contact,
  Course,
  Counsellor,
  Dashboard,
  Deal,
  FollowUp,
  KbEntry,
  Lead,
  LeadNote,
  Me,
  Overview,
  SetupState,
  StoredFile,
  Task,
  WhatsAppState,
  WorkspaceInvite,
  WorkspaceMember,
} from '../../shared/types'

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message)
  }
}

const WORKSPACE_KEY = 'leadpilot.workspace'

/**
 * The workspace the browser last chose. It is a preference, not a permission:
 * the Worker checks membership before honouring it and falls back to the user's
 * first active workspace.
 */
export function activeWorkspaceId(): string | null {
  try {
    return localStorage.getItem(WORKSPACE_KEY)
  } catch {
    return null
  }
}

export function selectWorkspace(workspaceId: string | null) {
  try {
    if (workspaceId) localStorage.setItem(WORKSPACE_KEY, workspaceId)
    else localStorage.removeItem(WORKSPACE_KEY)
  } catch {
    /* storage unavailable */
  }
  // A platform admin switching into a business workspace should land in it.
  window.location.assign(window.location.pathname.startsWith('/platform') ? '/' : window.location.href)
}

export async function api<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {}
  const workspaceId = activeWorkspaceId()
  const response = await fetch(`/api${path}`, {
    credentials: 'same-origin',
    ...rest,
    headers: {
      accept: 'application/json',
      ...(json !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(workspaceId ? { 'x-workspace-id': workspaceId } : {}),
      ...(rest.headers ?? {}),
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  })
  if (!response.ok) {
    let message = response.statusText
    let code: string | undefined
    try {
      const body = (await response.json()) as { error?: string; message?: string }
      message = body.message ?? body.error ?? message
      code = body.error
    } catch {
      /* no body */
    }
    throw new ApiError(response.status, message, code)
  }
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

// Queries

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me'), retry: false, staleTime: 60_000 })

/** Vocabulary, fields and pipeline for the active workspace. */
const education = industryProfile('education')
export const FALLBACK_CONFIG: WorkspaceConfig = {
  industry: 'education',
  industryLabel: education.label,
  terminology: education.terminology,
  labels: education.labels,
  show: education.show,
  fields: education.fields,
  categories: education.categories,
  sources: education.sources,
  stages: education.stages,
  faqCategories: education.faqCategories,
}
export function useWorkspaceConfig(): WorkspaceConfig {
  return useMe().data?.config ?? FALLBACK_CONFIG
}
export const useOverview = () => useQuery({ queryKey: ['overview'], queryFn: () => api<Overview>('/overview') })

export interface ContactsQuery {
  q?: string
  status?: string
  companyId?: string
  sort?: 'activity' | 'name'
  page?: number
}
export interface LeadsQuery {
  q?: string
  stage?: string
  source?: string
  course?: string
  counsellorId?: string
  priority?: string
  sort?: 'recent' | 'name' | 'followup'
  page?: number
  pageSize?: number
}

export const useLeads = (query: LeadsQuery = {}) =>
  useQuery({
    queryKey: ['leads', query],
    queryFn: () => {
      const params = new URLSearchParams()
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== '') params.set(key, String(value))
      }
      return api<{ items: Lead[]; total: number; page: number; pageSize: number }>(`/leads?${params}`)
    },
    placeholderData: (previous) => previous,
  })

export const useLeadMeta = () =>
  useQuery({ queryKey: ['lead-meta'], queryFn: () => api<{ courses: string[] }>('/leads/meta'), staleTime: 60_000 })

export const useLead = (id: string | null | undefined) =>
  useQuery({
    queryKey: ['lead', id],
    queryFn: () => api<{ lead: Lead; notes: LeadNote[]; followUps: FollowUp[] }>(`/leads/${id}`),
    enabled: Boolean(id),
  })

export const useCounsellors = () =>
  useQuery({ queryKey: ['counsellors'], queryFn: () => api<{ items: Counsellor[] }>('/counsellors') })

export const useFollowUps = (query: { scope?: string; counsellorId?: string; leadId?: string } = {}) =>
  useQuery({
    queryKey: ['followups', query],
    queryFn: () => {
      const params = new URLSearchParams()
      for (const [key, value] of Object.entries(query)) if (value) params.set(key, value)
      return api<{ items: FollowUp[] }>(`/followups?${params}`)
    },
    placeholderData: (previous) => previous,
  })

export const useSetup = () => useQuery({ queryKey: ['setup'], queryFn: () => api<SetupState>('/setup') })
export const useCourses = () => useQuery({ queryKey: ['courses'], queryFn: () => api<{ items: Course[] }>('/courses') })
export const useMembers = () =>
  useQuery({ queryKey: ['members'], queryFn: () => api<{ items: WorkspaceMember[]; invites: WorkspaceInvite[] }>('/members') })
export const useDashboard = () => useQuery({ queryKey: ['dashboard'], queryFn: () => api<Dashboard>('/dashboard') })
export const useAnalytics = () => useQuery({ queryKey: ['analytics'], queryFn: () => api<Analytics>('/analytics') })
export const useKb = () =>
  useQuery({
    queryKey: ['kb'],
    queryFn: () => api<{ items: KbEntry[]; counts: { total: number; pending: number; approved: number; archived: number } }>('/assistant/kb'),
  })
export const useWhatsApp = () => useQuery({ queryKey: ['whatsapp'], queryFn: () => api<WhatsAppState>('/whatsapp') })
export const askAssistant = (question: string) => api<AskResponse>('/assistant/ask', { method: 'POST', json: { question } })
export const useContacts = (query: ContactsQuery) =>
  useQuery({
    queryKey: ['contacts', query],
    queryFn: () => {
      const params = new URLSearchParams()
      if (query.q) params.set('q', query.q)
      if (query.status) params.set('status', query.status)
      if (query.companyId) params.set('companyId', query.companyId)
      if (query.sort) params.set('sort', query.sort)
      if (query.page) params.set('page', String(query.page))
      return api<{ items: Contact[]; total: number; page: number; pageSize: number }>(`/contacts?${params}`)
    },
    placeholderData: (previous) => previous,
  })

export const useContact = (id: string | undefined) =>
  useQuery({
    queryKey: ['contact', id],
    queryFn: () => api<{ contact: Contact; activities: Activity[]; deals: Deal[]; files: StoredFile[] }>(`/contacts/${id}`),
    enabled: Boolean(id),
  })

export const useCompanies = (q = '') =>
  useQuery({
    queryKey: ['companies', q],
    queryFn: () => api<{ items: Company[] }>(`/companies?q=${encodeURIComponent(q)}`),
    placeholderData: (previous) => previous,
  })

export const useCompany = (id: string | undefined) =>
  useQuery({
    queryKey: ['company', id],
    queryFn: () => api<{ company: Company; contacts: Contact[]; deals: Deal[]; activities: Activity[] }>(`/companies/${id}`),
    enabled: Boolean(id),
  })

export const useDeals = () => useQuery({ queryKey: ['deals'], queryFn: () => api<{ items: Deal[] }>('/deals') })
export const useDeal = (id: string | null) =>
  useQuery({
    queryKey: ['deal', id],
    queryFn: () => api<{ deal: Deal; activities: Activity[]; files: StoredFile[] }>(`/deals/${id}`),
    enabled: Boolean(id),
  })
export const useTasks = () => useQuery({ queryKey: ['tasks'], queryFn: () => api<{ items: Task[] }>('/tasks') })

export const useSearch = (q: string) =>
  useQuery({
    queryKey: ['search', q],
    queryFn: () =>
      api<{
        contacts: { id: string; name: string; email: string | null; hue: number }[]
        companies: { id: string; name: string; domain: string | null; hue: number }[]
        deals: { id: string; title: string; stage: string; value: number }[]
        leads: { id: string; name: string; phone: string; stage: string; course: string | null }[]
      }>(`/search?q=${encodeURIComponent(q)}`),
    enabled: q.trim().length > 0,
    staleTime: 10_000,
  })

// Mutations. Each invalidates the lists it can affect; detail pages refetch
// through their own keys.

export function useInvalidate() {
  const client = useQueryClient()
  return (...keys: string[]) => Promise.all(keys.map((key) => client.invalidateQueries({ queryKey: [key] })))
}

export function useApiMutation<TInput, TResult>(
  run: (input: TInput) => Promise<TResult>,
  invalidates: string[],
  options?: { onSuccess?: (result: TResult, input: TInput) => void; onError?: (error: Error) => void },
) {
  const invalidate = useInvalidate()
  return useMutation({
    mutationFn: run,
    onSuccess: async (result, input) => {
      await invalidate(...invalidates)
      options?.onSuccess?.(result, input)
    },
    onError: (error) => options?.onError?.(error),
  })
}

export async function uploadFile(
  file: File,
  target: { contactId?: string; dealId?: string; companyId?: string },
): Promise<StoredFile> {
  const form = new FormData()
  form.set('file', file)
  if (target.contactId) form.set('contactId', target.contactId)
  if (target.dealId) form.set('dealId', target.dealId)
  if (target.companyId) form.set('companyId', target.companyId)
  const result = await api<{ file: StoredFile }>('/files', { method: 'POST', body: form })
  return result.file
}

export async function uploadAvatar(contactId: string, file: File): Promise<string> {
  const form = new FormData()
  form.set('file', file)
  const result = await api<{ avatarKey: string }>(`/files/avatar/${contactId}`, { method: 'PUT', body: form })
  return result.avatarKey
}
