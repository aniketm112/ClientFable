// Plan catalogue and entitlements. Prices are list prices for architecture and
// display only: no payment provider is connected and nothing is charged.
export type PlanId = 'starter' | 'growth' | 'scale'
export type UsageMetric = 'leads' | 'seats' | 'faq' | 'publicQuestions'

export type PlanLimits = Record<UsageMetric, number>

export type Plan = {
  id: PlanId
  label: string
  /** Monthly list price in INR. Not billed anywhere in the product yet. */
  priceInr: number
  blurb: string
  limits: PlanLimits
}

export const PLANS: Record<PlanId, Plan> = {
  starter: {
    id: 'starter',
    label: 'Starter',
    priceInr: 0,
    blurb: 'For one small team getting organised.',
    limits: { leads: 300, seats: 3, faq: 100, publicQuestions: 300 },
  },
  growth: {
    id: 'growth',
    label: 'Growth',
    priceInr: 1999,
    blurb: 'For a growing institute with a small admissions team.',
    limits: { leads: 3000, seats: 15, faq: 1000, publicQuestions: 3000 },
  },
  scale: {
    id: 'scale',
    label: 'Scale',
    priceInr: 4999,
    blurb: 'For multi-team operations with high enquiry volume.',
    limits: { leads: 25000, seats: 50, faq: 10000, publicQuestions: 25000 },
  },
}

export const PLAN_IDS = Object.keys(PLANS) as PlanId[]

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PLANS, value)
}

/** Unknown or legacy plan names fall back to the safest (smallest) plan. */
export function planFor(value: string | null | undefined): Plan {
  return isPlanId(value) ? PLANS[value] : PLANS.starter
}
