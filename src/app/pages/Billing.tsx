import { useQuery } from '@tanstack/react-query'

import { Badge, Card, PageHeader, Skeleton } from '../components/ui'
import { api, ApiError } from '../lib/api'

type Plan = {
  id: string
  label: string
  priceInr: number
  blurb: string
  limits: { leads: number; seats: number; faq: number; publicQuestions: number }
}

type BillingData = {
  plan: Plan
  period: string
  usage: { leads: number; seats: number; faq: number; publicQuestions: number }
  plans: Plan[]
  paymentsConnected: false
  notice: string
}

const labels = { leads: 'Enquiries', seats: 'Team seats', faq: 'FAQ answers', publicQuestions: 'Public questions' } as const

export function Billing() {
  const { data, isLoading, error } = useQuery({ queryKey: ['billing'], queryFn: () => api<BillingData>('/billing') })
  if (isLoading) return <Skeleton className="m-8 h-64" />

  if (!data) {
    const status = error instanceof ApiError ? error.status : undefined
    return (
      <div className="mx-auto max-w-[900px] px-4 py-5 sm:p-8">
        <PageHeader title="Plan & usage" subtitle="What this workspace can use this month, and how close it is to its limits." />
        <Card className="mt-6 p-5">
          <h2 className="text-[15px] font-semibold">Plan details are restricted for your role</h2>
          <p className="mt-2 text-[13px] text-muted" role="status">
            {status === 403 || status === undefined
              ? 'Your role can use this workspace, but only a Business Admin can see plan and usage figures. Ask a Business Admin if you need the current plan or limits.'
              : 'Plan and usage figures could not be loaded. Check your connection and try again.'}
          </p>
          {status === 403 && (
            <p className="mt-2 text-[12px] text-faint">This is an access rule of the workspace, not an outage.</p>
          )}
        </Card>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-[900px] px-4 py-5 sm:p-8">
      <PageHeader title="Plan & usage" subtitle="What this workspace can use this month, and how close it is to its limits." />

      <Card className="mt-6 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold">{data.plan.label} plan</h2>
              <Badge tone="success">Active</Badge>
              <Badge tone="neutral">Payments not connected</Badge>
            </div>
            <p className="mt-1 text-[12.5px] text-muted">{data.plan.blurb}</p>
          </div>
          <div className="text-right">
            <div className="text-[20px] font-semibold">{data.plan.priceInr === 0 ? '₹0' : `₹${data.plan.priceInr.toLocaleString('en-IN')}`}</div>
            <div className="text-[11.5px] text-faint">list price / month · not billed</div>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {(Object.keys(labels) as (keyof typeof labels)[]).map((metric) => {
            const limit = data.plan.limits[metric]
            const used = data.usage[metric]
            const percent = Math.min(100, Math.round((used / Math.max(1, limit)) * 100))
            return (
              <div key={metric} className="rounded-control border border-line bg-raised/40 p-3">
                <div className="flex items-center justify-between text-[12.5px]">
                  <span className="font-medium">{labels[metric]}</span>
                  <span className="text-muted">
                    {used.toLocaleString('en-IN')} / {limit.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
                  <div className={percent >= 100 ? 'h-full bg-danger' : percent >= 80 ? 'h-full bg-warning' : 'h-full bg-accent'} style={{ width: `${percent}%` }} />
                </div>
                {metric === 'publicQuestions' && <div className="mt-1 text-[11px] text-faint">Resets monthly · period {data.period}</div>}
              </div>
            )
          })}
        </div>
        <p className="mt-4 rounded-control border border-warning/30 bg-warning-soft/50 px-3 py-2 text-[12px] text-warning">{data.notice}</p>
      </Card>

      <h2 className="mt-8 text-[14px] font-semibold">Available plans</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        {data.plans.map((plan) => (
          <Card key={plan.id} className={plan.id === data.plan.id ? 'border-accent/50 p-4' : 'p-4'}>
            <div className="flex items-center justify-between">
              <span className="text-[13.5px] font-semibold">{plan.label}</span>
              {plan.id === data.plan.id && <Badge tone="success">Current</Badge>}
            </div>
            <div className="mt-2 text-[18px] font-semibold">{plan.priceInr === 0 ? '₹0' : `₹${plan.priceInr.toLocaleString('en-IN')}`}</div>
            <p className="text-[11.5px] text-faint">per month, list price</p>
            <ul className="mt-3 space-y-1 text-[12px] text-muted">
              <li>{plan.limits.leads.toLocaleString('en-IN')} enquiries</li>
              <li>{plan.limits.seats} team seats</li>
              <li>{plan.limits.faq.toLocaleString('en-IN')} FAQ answers</li>
              <li>{plan.limits.publicQuestions.toLocaleString('en-IN')} public questions / month</li>
            </ul>
          </Card>
        ))}
      </div>
      <p className="mt-4 text-[12px] text-muted">
        Plan changes are handled by the platform administrator. No card is collected and no payment provider is active in this build.
      </p>
    </div>
  )
}
