// Industry profiles for the one shared CRM. A profile changes vocabulary, the
// lead fields shown, enquiry categories, default pipeline stages and FAQ
// categories. Workspaces may override their pipeline stages; everything else is
// profile-driven so a new industry is a new entry here, not a new app.
import type { WorkspaceIndustry } from './types'

export type StageKind = 'open' | 'won' | 'lost'

export interface StageDef {
  key: string
  label: string
  short: string
  kind: StageKind
}

export interface IndustryField {
  key: string
  label: string
  type: 'text' | 'number' | 'date' | 'select'
  options?: string[]
  placeholder?: string
}

export interface IndustryTerminology {
  lead: string
  leadPlural: string
  staff: string
  staffPlural: string
  course: string
  coursePlural: string
  category: string
  pipeline: string
  followUp: string
}

export interface IndustryProfile {
  key: WorkspaceIndustry
  label: string
  terminology: IndustryTerminology
  labels: { personName: string; parent: string; course: string; notes: string }
  show: { parent: boolean; grade: boolean; exam: boolean; city: boolean }
  fields: IndustryField[]
  categories: string[]
  sources: string[]
  stages: StageDef[]
  faqCategories: string[]
}

const open = (key: string, label: string, short: string): StageDef => ({ key, label, short, kind: 'open' })
const won = (key: string, label: string, short: string): StageDef => ({ key, label, short, kind: 'won' })
const lost = (key: string, label: string, short: string): StageDef => ({ key, label, short, kind: 'lost' })

const COMMON_SOURCES = ['Website', 'Google Ads', 'Instagram', 'WhatsApp', 'Referral', 'Walk-in', 'Phone enquiry']

export const INDUSTRY_PROFILES: Record<WorkspaceIndustry, IndustryProfile> = {
  education: {
    key: 'education',
    label: 'Education & coaching',
    terminology: {
      lead: 'enquiry',
      leadPlural: 'enquiries',
      staff: 'counsellor',
      staffPlural: 'counsellors',
      course: 'course',
      coursePlural: 'courses',
      category: 'Enquiry type',
      pipeline: 'Admissions pipeline',
      followUp: 'Follow-up',
    },
    labels: { personName: 'Student name', parent: 'Parent / guardian', course: 'Interested course', notes: 'What did the family ask about? Any preferences?' },
    show: { parent: true, grade: true, exam: true, city: true },
    fields: [],
    categories: ['Admission', 'Demo class', 'Fees & scholarships', 'Batch timings', 'Hostel', 'Other'],
    sources: [...COMMON_SOURCES, 'School Visit', 'Newspaper Ad'],
    stages: [
      open('new', 'New enquiry', 'New'),
      open('contacted', 'Contacted', 'Contacted'),
      open('interested', 'Interested', 'Interested'),
      open('demo_scheduled', 'Demo scheduled', 'Demo'),
      open('demo_completed', 'Demo completed', 'Demo done'),
      open('follow_up', 'Follow-up', 'Follow-up'),
      won('converted', 'Converted', 'Converted'),
      lost('lost', 'Lost', 'Lost'),
    ],
    faqCategories: ['Fees', 'Scholarships', 'Batches', 'Demo', 'Admission', 'Hostel', 'Results', 'Faculty', 'Refunds', 'Tests', 'Contact'],
  },
  healthcare: {
    key: 'healthcare',
    label: 'Healthcare & clinics',
    terminology: {
      lead: 'patient enquiry',
      leadPlural: 'patient enquiries',
      staff: 'receptionist',
      staffPlural: 'reception staff',
      course: 'service',
      coursePlural: 'services',
      category: 'Enquiry type',
      pipeline: 'Patient pipeline',
      followUp: 'Follow-up',
    },
    labels: { personName: 'Patient name', parent: 'Attendant / guardian', course: 'Service enquired', notes: 'What did the patient ask about? Do not record diagnoses here.' },
    show: { parent: true, grade: false, exam: false, city: true },
    fields: [
      { key: 'age', label: 'Age', type: 'number' },
      { key: 'preferred_time', label: 'Preferred appointment time', type: 'text', placeholder: 'e.g. weekday evenings' },
      { key: 'referred_by', label: 'Referred by', type: 'text' },
    ],
    categories: ['Appointment', 'Treatment enquiry', 'Cost estimate', 'Insurance', 'Reports', 'Other'],
    sources: [...COMMON_SOURCES, 'Doctor referral', 'Health portal'],
    stages: [
      open('new', 'New enquiry', 'New'),
      open('contacted', 'Contacted', 'Contacted'),
      open('appointment_scheduled', 'Appointment scheduled', 'Booked'),
      open('appointment_completed', 'Appointment completed', 'Visited'),
      open('consultation', 'In consultation', 'Consult'),
      won('converted', 'Treatment started', 'Started'),
      lost('lost', 'Not proceeding', 'Lost'),
    ],
    faqCategories: ['Services', 'Appointments', 'Fees', 'Insurance', 'Timings', 'Location', 'Preparation', 'Contact'],
  },
  real_estate: {
    key: 'real_estate',
    label: 'Real estate',
    terminology: {
      lead: 'property enquiry',
      leadPlural: 'property enquiries',
      staff: 'sales agent',
      staffPlural: 'sales agents',
      course: 'property',
      coursePlural: 'properties',
      category: 'Requirement',
      pipeline: 'Sales pipeline',
      followUp: 'Follow-up',
    },
    labels: { personName: 'Client name', parent: 'Co-applicant', course: 'Property of interest', notes: 'Requirement, budget and locality discussed' },
    show: { parent: false, grade: false, exam: false, city: true },
    fields: [
      { key: 'budget', label: 'Budget (₹)', type: 'number' },
      { key: 'property_type', label: 'Property type', type: 'select', options: ['Apartment', 'Villa', 'Plot', 'Commercial', 'Rental'] },
      { key: 'bedrooms', label: 'Bedrooms', type: 'select', options: ['1 BHK', '2 BHK', '3 BHK', '4+ BHK', 'Not applicable'] },
      { key: 'locality', label: 'Preferred locality', type: 'text' },
    ],
    categories: ['Buy', 'Rent', 'Investment', 'Site visit', 'Resale', 'Other'],
    sources: [...COMMON_SOURCES, 'Property portal', 'Hoarding', 'Broker'],
    stages: [
      open('new', 'New enquiry', 'New'),
      open('contacted', 'Contacted', 'Contacted'),
      open('qualified', 'Qualified', 'Qualified'),
      open('site_visit_scheduled', 'Site visit scheduled', 'Visit set'),
      open('site_visit_done', 'Site visit done', 'Visited'),
      open('negotiation', 'Negotiation', 'Negotiation'),
      won('converted', 'Booked', 'Booked'),
      lost('lost', 'Lost', 'Lost'),
    ],
    faqCategories: ['Listings', 'Pricing', 'Site visits', 'Documentation', 'Home loans', 'Possession', 'Contact'],
  },
  salon: {
    key: 'salon',
    label: 'Salon & beauty',
    terminology: {
      lead: 'client enquiry',
      leadPlural: 'client enquiries',
      staff: 'stylist',
      staffPlural: 'stylists',
      course: 'service',
      coursePlural: 'services',
      category: 'Enquiry type',
      pipeline: 'Appointment pipeline',
      followUp: 'Follow-up',
    },
    labels: { personName: 'Client name', parent: 'Referred by', course: 'Service interested in', notes: 'Preferences, allergies or previous treatments' },
    show: { parent: false, grade: false, exam: false, city: true },
    fields: [
      { key: 'preferred_stylist', label: 'Preferred stylist', type: 'text' },
      { key: 'preferred_time', label: 'Preferred time', type: 'text' },
    ],
    categories: ['Appointment', 'Service price', 'Bridal package', 'Membership', 'Other'],
    sources: [...COMMON_SOURCES, 'Google Maps', 'Repeat client'],
    stages: [
      open('new', 'New enquiry', 'New'),
      open('contacted', 'Contacted', 'Contacted'),
      open('appointment_booked', 'Appointment booked', 'Booked'),
      open('appointment_done', 'Service delivered', 'Served'),
      open('follow_up', 'Follow-up', 'Follow-up'),
      won('converted', 'Package sold', 'Sold'),
      lost('lost', 'Lost', 'Lost'),
    ],
    faqCategories: ['Services', 'Pricing', 'Appointments', 'Bridal', 'Products', 'Timings', 'Contact'],
  },
  fitness: {
    key: 'fitness',
    label: 'Fitness & gyms',
    terminology: {
      lead: 'membership enquiry',
      leadPlural: 'membership enquiries',
      staff: 'trainer',
      staffPlural: 'trainers',
      course: 'membership plan',
      coursePlural: 'plans',
      category: 'Goal',
      pipeline: 'Membership pipeline',
      followUp: 'Follow-up',
    },
    labels: { personName: 'Member name', parent: 'Emergency contact', course: 'Plan interested in', notes: 'Fitness goal, injuries and preferred schedule' },
    show: { parent: false, grade: false, exam: false, city: true },
    fields: [
      { key: 'goal', label: 'Fitness goal', type: 'select', options: ['Weight loss', 'Muscle gain', 'General fitness', 'Sports training', 'Rehabilitation'] },
      { key: 'preferred_time', label: 'Preferred training time', type: 'text' },
    ],
    categories: ['Trial', 'Membership', 'Personal training', 'Group class', 'Other'],
    sources: [...COMMON_SOURCES, 'Google Maps', 'Corporate tie-up'],
    stages: [
      open('new', 'New enquiry', 'New'),
      open('contacted', 'Contacted', 'Contacted'),
      open('trial_scheduled', 'Trial scheduled', 'Trial set'),
      open('trial_done', 'Trial completed', 'Trial done'),
      open('follow_up', 'Follow-up', 'Follow-up'),
      won('converted', 'Membership sold', 'Joined'),
      lost('lost', 'Lost', 'Lost'),
    ],
    faqCategories: ['Membership plans', 'Pricing', 'Trainers', 'Timings', 'Facilities', 'Trial', 'Contact'],
  },
  automobile: {
    key: 'automobile',
    label: 'Automobile',
    terminology: {
      lead: 'vehicle enquiry',
      leadPlural: 'vehicle enquiries',
      staff: 'sales advisor',
      staffPlural: 'sales advisors',
      course: 'model',
      coursePlural: 'models',
      category: 'Enquiry type',
      pipeline: 'Sales pipeline',
      followUp: 'Follow-up',
    },
    labels: { personName: 'Customer name', parent: 'Co-buyer', course: 'Model of interest', notes: 'Variant, colour and finance preferences' },
    show: { parent: false, grade: false, exam: false, city: true },
    fields: [
      { key: 'budget', label: 'Budget (₹)', type: 'number' },
      { key: 'variant', label: 'Preferred variant', type: 'text' },
      { key: 'exchange', label: 'Exchange vehicle', type: 'text' },
    ],
    categories: ['Test drive', 'Price quote', 'Finance', 'Service', 'Exchange', 'Other'],
    sources: [...COMMON_SOURCES, 'Auto portal', 'Showroom walk-in', 'Newspaper Ad'],
    stages: [
      open('new', 'New enquiry', 'New'),
      open('contacted', 'Contacted', 'Contacted'),
      open('test_drive_scheduled', 'Test drive scheduled', 'TD set'),
      open('test_drive_done', 'Test drive done', 'TD done'),
      open('negotiation', 'Negotiation', 'Negotiation'),
      won('converted', 'Booked', 'Booked'),
      lost('lost', 'Lost', 'Lost'),
    ],
    faqCategories: ['Models', 'Pricing', 'Test drive', 'Finance', 'Exchange', 'Service', 'Contact'],
  },
  professional_services: {
    key: 'professional_services',
    label: 'Professional services',
    terminology: {
      lead: 'client enquiry',
      leadPlural: 'client enquiries',
      staff: 'consultant',
      staffPlural: 'consultants',
      course: 'engagement',
      coursePlural: 'services',
      category: 'Enquiry type',
      pipeline: 'Engagement pipeline',
      followUp: 'Follow-up',
    },
    labels: { personName: 'Client name', parent: 'Company', course: 'Service of interest', notes: 'Scope, timeline and decision makers' },
    show: { parent: true, grade: false, exam: false, city: true },
    fields: [
      { key: 'budget', label: 'Indicative budget (₹)', type: 'number' },
      { key: 'timeline', label: 'Expected timeline', type: 'text' },
    ],
    categories: ['Consultation', 'Proposal request', 'Retainer', 'One-off project', 'Other'],
    sources: [...COMMON_SOURCES, 'LinkedIn', 'Partner referral'],
    stages: [
      open('new', 'New enquiry', 'New'),
      open('contacted', 'Contacted', 'Contacted'),
      open('qualified', 'Qualified', 'Qualified'),
      open('proposal_sent', 'Proposal sent', 'Proposal'),
      open('negotiation', 'Negotiation', 'Negotiation'),
      won('converted', 'Engaged', 'Engaged'),
      lost('lost', 'Lost', 'Lost'),
    ],
    faqCategories: ['Services', 'Pricing', 'Process', 'Timelines', 'Engagement', 'Contact'],
  },
  other: {
    key: 'other',
    label: 'Other business',
    terminology: {
      lead: 'enquiry',
      leadPlural: 'enquiries',
      staff: 'team member',
      staffPlural: 'team',
      course: 'product or service',
      coursePlural: 'products & services',
      category: 'Enquiry type',
      pipeline: 'Enquiry pipeline',
      followUp: 'Follow-up',
    },
    labels: { personName: 'Customer name', parent: 'Companion / contact', course: 'Product or service', notes: 'What does the customer need?' },
    show: { parent: false, grade: false, exam: false, city: true },
    fields: [{ key: 'requirement', label: 'Requirement', type: 'text' }],
    categories: ['General enquiry', 'Sales', 'Support', 'Quotation', 'Other'],
    sources: COMMON_SOURCES,
    stages: [
      open('new', 'New enquiry', 'New'),
      open('contacted', 'Contacted', 'Contacted'),
      open('qualified', 'Qualified', 'Qualified'),
      open('follow_up', 'Follow-up', 'Follow-up'),
      won('converted', 'Won', 'Won'),
      lost('lost', 'Lost', 'Lost'),
    ],
    faqCategories: ['Products', 'Pricing', 'Support', 'Timings', 'Contact'],
  },
}

export function industryProfile(key: string | null | undefined): IndustryProfile {
  return INDUSTRY_PROFILES[(key ?? 'other') as WorkspaceIndustry] ?? INDUSTRY_PROFILES.other
}

/** Stages a workspace actually uses: its own override, else the industry default. */
export function stagesFor(industry: string | null | undefined, override: string | null | undefined): StageDef[] {
  if (override) {
    try {
      const parsed = JSON.parse(override) as unknown
      if (Array.isArray(parsed) && parsed.length >= 2) {
        const stages = parsed
          .filter((entry): entry is StageDef => Boolean(entry && typeof entry === 'object' && (entry as StageDef).key && (entry as StageDef).label))
          .map((entry) => ({
            key: String(entry.key).slice(0, 40),
            label: String(entry.label).slice(0, 40),
            short: String(entry.short || entry.label).slice(0, 12),
            kind: (entry.kind === 'won' || entry.kind === 'lost' ? entry.kind : 'open') as StageKind,
          }))
        if (stages.length >= 2 && stages.some((s) => s.kind === 'won') && stages.some((s) => s.kind === 'lost')) return stages
      }
    } catch {
      /* fall through to the industry default */
    }
  }
  return industryProfile(industry).stages
}

/** Validates a client-supplied pipeline. Returns an error message or null. */
export function stagePipelineProblem(value: unknown): string | null {
  if (!Array.isArray(value) || value.length < 2 || value.length > 12) return 'A pipeline needs between 2 and 12 stages.'
  const keys = new Set<string>()
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') return 'Each stage needs a key, label and type.'
    const stage = entry as StageDef
    const key = String(stage.key ?? '').trim().toLowerCase()
    if (!/^[a-z0-9_]{2,40}$/.test(key)) return 'Stage keys may contain lowercase letters, numbers and underscores (2–40 characters).'
    if (keys.has(key)) return `Duplicate stage key "${key}".`
    keys.add(key)
    const label = String(stage.label ?? '').trim()
    if (!label || label.length > 40) return 'Each stage needs a label of 1–40 characters.'
    if (!['open', 'won', 'lost'].includes(stage.kind)) return `Stage "${label}" must be open, won or lost.`
  }
  const kinds = [...keys].length ? (value as StageDef[]).map((stage) => stage.kind) : []
  if (!kinds.includes('won') || !kinds.includes('lost')) return 'Mark at least one stage as won and one as lost.'
  return null
}
