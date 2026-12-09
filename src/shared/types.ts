// Types shared by the Worker (src/worker) and the app (src/app).
import type { IndustryField, IndustryTerminology, StageDef } from './industries'

export type ContactStatus = 'lead' | 'active' | 'customer' | 'churned'
export const CONTACT_STATUSES: ContactStatus[] = ['lead', 'active', 'customer', 'churned']

export type DealStage = 'lead' | 'qualified' | 'proposal' | 'negotiation' | 'won' | 'lost'
export const DEAL_STAGES: { key: DealStage; label: string }[] = [
  { key: 'lead', label: 'Lead' },
  { key: 'qualified', label: 'Qualified' },
  { key: 'proposal', label: 'Proposal' },
  { key: 'negotiation', label: 'Negotiation' },
  { key: 'won', label: 'Won' },
  { key: 'lost', label: 'Lost' },
]

export type ActivityKind = 'note' | 'call' | 'email' | 'meeting' | 'stage' | 'file' | 'created'

export interface Company {
  id: string
  name: string
  domain: string | null
  industry: string | null
  size: string | null
  location: string | null
  hue: number
  createdAt: number
  updatedAt: number
  contactCount?: number
  dealCount?: number
  openValue?: number
}

export interface Contact {
  id: string
  companyId: string | null
  companyName?: string | null
  firstName: string
  lastName: string
  email: string | null
  phone: string | null
  title: string | null
  status: ContactStatus
  avatarKey: string | null
  hue: number
  lastActivityAt: number
  createdAt: number
  updatedAt: number
}

export interface Deal {
  id: string
  title: string
  companyId: string | null
  companyName?: string | null
  contactId: string | null
  contactName?: string | null
  contactHue?: number | null
  value: number
  stage: DealStage
  position: number
  closeDate: string | null
  createdAt: number
  updatedAt: number
}

export interface Activity {
  id: string
  kind: ActivityKind
  body: string
  contactId: string | null
  dealId: string | null
  companyId: string | null
  contactName?: string | null
  dealTitle?: string | null
  createdAt: number
}

export interface Task {
  id: string
  title: string
  dueAt: number | null
  doneAt: number | null
  contactId: string | null
  dealId: string | null
  contactName?: string | null
  dealTitle?: string | null
  createdAt: number
}

export interface StoredFile {
  id: string
  name: string
  size: number
  mime: string
  contactId: string | null
  dealId: string | null
  companyId: string | null
  createdAt: number
}

export type WorkspaceMode = 'uninitialized' | 'real' | 'demo'

// ---- Platform, tenancy and roles -----------------------------------------

export type WorkspaceRole = 'business_admin' | 'staff' | 'viewer'
export type PlatformRole = 'none' | 'super_admin'
export type WorkspaceStatus = 'active' | 'pending' | 'suspended'
export type WorkspaceIndustry =
  | 'education'
  | 'healthcare'
  | 'real_estate'
  | 'salon'
  | 'fitness'
  | 'automobile'
  | 'professional_services'
  | 'other'

export const WORKSPACE_INDUSTRIES: { key: WorkspaceIndustry; label: string }[] = [
  { key: 'education', label: 'Education & coaching' },
  { key: 'healthcare', label: 'Healthcare & clinics' },
  { key: 'real_estate', label: 'Real estate' },
  { key: 'salon', label: 'Salon & beauty' },
  { key: 'fitness', label: 'Fitness & gyms' },
  { key: 'automobile', label: 'Automobile' },
  { key: 'professional_services', label: 'Professional services' },
  { key: 'other', label: 'Other' },
]

/** Capabilities enforced by the Worker. Keep in sync with src/worker/tenant.ts. */
export type Permission =
  | 'leads.read'
  | 'leads.write'
  | 'leads.delete'
  | 'followups.read'
  | 'followups.write'
  | 'counsellors.read'
  | 'counsellors.write'
  | 'courses.read'
  | 'courses.write'
  | 'kb.read'
  | 'kb.write'
  | 'whatsapp.read'
  | 'whatsapp.write'
  | 'insights.read'
  | 'records.read'
  | 'records.write'
  | 'files.read'
  | 'files.write'
  | 'settings.read'
  | 'settings.write'
  | 'members.manage'
  | 'data.export'
  | 'data.reset'
  | 'audit.read'
  | 'platform.manage'

export interface WorkspaceProfile {
  id: string
  name: string
  industry: WorkspaceIndustry
  status: WorkspaceStatus
  plan: string
  seededAt: number | null
  mode: WorkspaceMode
  onboardedAt: number | null
  contactPhone: string | null
  contactEmail: string | null
  address: string | null
  timings: string | null
  /** Stable public FAQ identifier; null until a link is first enabled. */
  publicFaqSlug: string | null
  publicFaqEnabled: boolean
}

export interface WorkspaceMembership {
  workspaceId: string
  workspaceName: string
  industry: WorkspaceIndustry
  role: WorkspaceRole
}

export interface Me {
  user: { sub: string; name?: string; email?: string; picture?: string }
  workspace: WorkspaceProfile
  config: WorkspaceConfig
  role: WorkspaceRole
  permissions: Permission[]
  platformRole: PlatformRole
  memberships: WorkspaceMembership[]
  capabilities: { database: boolean; files: boolean; auth: 'freebuff' | 'development' }
}

export interface WorkspaceMember {
  userSub: string
  name: string | null
  email: string | null
  role: WorkspaceRole
  status: string
  createdAt: number
}

export interface WorkspaceInvite {
  id: string
  email: string
  role: WorkspaceRole
  status: 'pending' | 'accepted' | 'revoked'
  createdAt: number
}

export interface Course {
  id: string
  name: string
  fee: number
  /** Archived courses stay readable on existing leads but are hidden from new selections. */
  active: boolean
  batchTimings: string | null
  notes: string | null
  createdAt: number
  updatedAt: number
}

export interface SetupState {
  workspace: WorkspaceProfile
  courses: Course[]
  counts: { counsellors: number; kb: number; leads: number }
}

export interface Overview {
  kpis: {
    pipelineValue: number
    wonThisMonth: number
    wonLastMonth: number
    openDeals: number
    newContacts: number
    tasksDue: number
  }
  revenueSeries: { label: string; value: number }[]
  stageTotals: { stage: DealStage; count: number; value: number }[]
  recentActivity: Activity[]
  upcomingTasks: Task[]
}

// ---- LeadPilot AI: admissions domain -------------------------------------

/**
 * Stage keys are workspace-defined. The defaults below are the education
 * pipeline and stay useful for demo data and fallbacks; every workspace's
 * actual pipeline (labels and won/lost semantics) comes from its config.
 */
export type LeadStage = string
export const LEAD_STAGES: { key: LeadStage; label: string; short: string }[] = [
  { key: 'new', label: 'New enquiry', short: 'New' },
  { key: 'contacted', label: 'Contacted', short: 'Contacted' },
  { key: 'interested', label: 'Interested', short: 'Interested' },
  { key: 'demo_scheduled', label: 'Demo scheduled', short: 'Demo' },
  { key: 'demo_completed', label: 'Demo completed', short: 'Demo done' },
  { key: 'follow_up', label: 'Follow-up', short: 'Follow-up' },
  { key: 'converted', label: 'Converted', short: 'Converted' },
  { key: 'lost', label: 'Lost', short: 'Lost' },
]

/** Stages that still count as an open admission opportunity. */
export const OPEN_STAGES: LeadStage[] = ['new', 'contacted', 'interested', 'demo_scheduled', 'demo_completed', 'follow_up']

export const LEAD_SOURCES = [
  'Instagram',
  'Google Ads',
  'Walk-in',
  'Referral',
  'School Visit',
  'Website',
  'WhatsApp',
  'Newspaper Ad',
] as const

export type LeadPriority = 'low' | 'medium' | 'high'
export const LEAD_PRIORITIES: LeadPriority[] = ['low', 'medium', 'high']

export const FOLLOWUP_CHANNELS = ['call', 'whatsapp', 'email', 'in_person'] as const
export type FollowUpChannel = (typeof FOLLOWUP_CHANNELS)[number]

export interface WorkspaceConfig {
  industry: WorkspaceIndustry
  industryLabel: string
  terminology: IndustryTerminology
  labels: { personName: string; parent: string; course: string; notes: string }
  show: { parent: boolean; grade: boolean; exam: boolean; city: boolean }
  fields: IndustryField[]
  categories: string[]
  sources: string[]
  stages: StageDef[]
  faqCategories: string[]
}

export interface Lead {
  id: string
  studentName: string
  parentName: string | null
  phone: string
  email: string | null
  city: string | null
  grade: string | null
  exam: string | null
  /** Industry enquiry category ("Demo class", "Test drive", …). */
  category: string | null
  /** Values for the industry's extra fields, keyed by field key. */
  customFields: Record<string, string>
  /** Display snapshot of the selected course, kept in sync with renames. */
  course: string | null
  /** Workspace course row this lead points at; null for historical free text. */
  courseId: string | null
  source: string
  stage: LeadStage
  counsellorId: string | null
  counsellorName?: string | null
  counsellorHue?: number | null
  priority: LeadPriority
  notes: string | null
  feeValue: number
  /** Recorded WhatsApp opt-in; nothing is sent without it. */
  waConsent: boolean
  followUpAt: number | null
  lastContactAt: number | null
  convertedAt: number | null
  createdAt: number
  updatedAt: number
  openFollowUps?: number
  nextFollowUp?: number | null
}

export interface Counsellor {
  id: string
  name: string
  email: string | null
  phone: string | null
  role: string
  target: number
  hue: number
  active: boolean
  createdAt: number
  leadCount: number
  convertedCount: number
  openFollowUps: number
  overdueFollowUps: number
  conversionRate: number
}

export interface FollowUp {
  id: string
  leadId: string | null
  studentName?: string | null
  stage?: LeadStage | null
  phone?: string | null
  counsellorId: string | null
  counsellorName?: string | null
  channel: FollowUpChannel
  note: string | null
  dueAt: number
  doneAt: number | null
  createdAt: number
}

export type LeadNoteKind = 'note' | 'call' | 'whatsapp' | 'email' | 'stage' | 'created'

export interface LeadNote {
  id: string
  leadId: string
  kind: LeadNoteKind
  body: string
  counsellorId: string | null
  counsellorName?: string | null
  createdAt: number
}

export type FaqStatus = 'pending' | 'approved' | 'archived'

export interface KbEntry {
  id: string
  category: string
  question: string
  answer: string
  /** Extra search terms, comma separated in the database. */
  keywords: string[]
  status: FaqStatus
  language: string
  source: 'manual' | 'import'
  createdAt: number
  updatedAt: number
}

export interface FaqCounts {
  total: number
  pending: number
  approved: number
  archived: number
}

export interface FaqImportSummary {
  id: string
  filename: string
  total: number
  inserted: number
  duplicates: number
  invalid: number
  createdAt: number
}

export interface FaqImportResult {
  importId: string
  total: number
  inserted: number
  duplicates: number
  invalid: number
  errors: { row: number; question?: string; reason: string }[]
  pending: boolean
}

export interface PublicFaqEntry {
  id: string
  category: string
  question: string
  answer: string
  keywords: string[]
}

export interface PublicFaqPage {
  business: {
    name: string
    industry: WorkspaceIndustry
    industryLabel: string
    terminology: IndustryTerminology
    contact: { phone: string | null; email: string | null; address: string | null; timings: string | null }
  }
  categories: string[]
  entries: PublicFaqEntry[]
  total: number
}

export interface PublicFaqAnswer extends AskResponse {
  business: { name: string }
  contact: { phone: string | null; email: string | null }
  guidance: string | null
}

export interface WaTemplate {
  id: string
  name: string
  category: string
  body: string
}

export interface WaMessage {
  id: string
  leadId: string | null
  studentName?: string | null
  phone?: string | null
  body: string
  /** queued = draft awaiting a human decision; approved = cleared to send once enabled. */
  status: 'queued' | 'approved' | 'sent' | 'delivered' | 'read' | 'failed'
  templateName?: string | null
  approvedAt?: number | null
  sentAt?: number | null
  error?: string | null
  createdAt: number
}

export interface Dashboard {
  kpis: {
    totalLeads: number
    newLeads: number
    contactedLeads: number
    interestedLeads: number
    convertedLeads: number
    pendingFollowUps: number
    overdueFollowUps: number
    conversionRate: number
    lostLeads: number
    pipelineValue: number
  }
  trend: { label: string; leads: number; converted: number }[]
  funnel: { stage: LeadStage; count: number }[]
  sources: { source: string; count: number; converted: number; rate: number }[]
  counsellorPerformance: { id: string; name: string; hue: number; leads: number; converted: number; rate: number; overdue: number }[]
  recentLeads: Lead[]
  upcomingFollowUps: FollowUp[]
}

export interface Analytics {
  totals: { leads: number; converted: number; lost: number; conversionRate: number; avgFee: number; pipelineValue: number }
  monthly: { label: string; leads: number; converted: number }[]
  stages: { stage: LeadStage; count: number }[]
  sources: { source: string; count: number; converted: number; lost: number; rate: number }[]
  counsellors: { id: string; name: string; role: string; hue: number; leads: number; converted: number; rate: number; openFollowUps: number; overdueFollowUps: number; target: number }[]
  courses: { course: string; count: number }[]
  cities: { city: string; count: number }[]
}

export interface AskResponse {
  matched: boolean
  answer: string | null
  confidence: number
  sources: { id: string; question: string; category: string }[]
  related: { id: string; question: string; category: string }[]
  suggestions: string[]
}

export interface WhatsAppConnection {
  wabaId: string
  phoneNumberId: string
  displayPhone: string | null
  status: string
  connectedAt: number
  lastError: string | null
}

export interface WhatsAppState {
  connected: boolean
  provider: string
  /** True only when the owner explicitly set WHATSAPP_SEND_ENABLED=true. */
  sendEnabled: boolean
  /** True when WHATSAPP_TOKEN_KEY can encrypt a stored access token. */
  tokenStorageReady: boolean
  /** True only when the webhook verify token and app secret are configured. */
  webhookConfigured: boolean
  connection: WhatsAppConnection | null
  templates: WaTemplate[]
  queue: WaMessage[]
}
