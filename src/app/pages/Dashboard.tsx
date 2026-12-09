import { ArrowRight, CalendarClock, Check, GraduationCap, Percent, PhoneCall, Plus, Sparkles, UserPlus, Users, XCircle } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { AreaChart, BarList, FunnelBars } from '../components/charts'
import { LeadForm, StageBadge } from '../components/leadpilot'
import { Avatar, Badge, Button, Card, Checkbox, PageHeader, Skeleton } from '../components/ui'
import { api, useApiMutation, useDashboard, useMe, useWorkspaceConfig } from '../lib/api'
import { cx } from '../lib/cx'
import { dueLabel, number, percent, rupees, rupeesCompact } from '../lib/format'


export function Dashboard() {
  const { data, isLoading } = useDashboard()
  const { data: me } = useMe()
  const config = useWorkspaceConfig()
  const wonLabel = config.stages.find((stage) => stage.kind === 'won')?.label ?? 'Converted'
  const lostLabel = config.stages.find((stage) => stage.kind === 'lost')?.label ?? 'Lost'
  const [creating, setCreating] = useState(false)
  const toggleFollowUp = useApiMutation(
    (input: { id: string; done: boolean }) => api(`/followups/${input.id}`, { method: 'PATCH', json: { done: input.done } }),
    ['dashboard', 'followups', 'leads', 'analytics'],
  )

  const hour = new Date().getHours()
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const first = me?.user.name?.split(' ')[0]

  const kpis = data
    ? [
        { label: `Total ${config.terminology.leadPlural}`, value: number(data.kpis.totalLeads), hint: 'all records', icon: Users, tone: 'text-fg' },
        { label: config.stages[0]?.label ?? 'New', value: number(data.kpis.newLeads), hint: 'awaiting first contact', icon: UserPlus, tone: 'text-info' },
        { label: config.stages.filter((s) => s.kind === 'open')[1]?.label ?? 'Contacted', value: number(data.kpis.contactedLeads), hint: 'in conversation', icon: PhoneCall, tone: 'text-info' },
        { label: config.stages.filter((s) => s.kind === 'open')[2]?.label ?? 'Interested', value: number(data.kpis.interestedLeads), hint: 'warm enquiries', icon: Sparkles, tone: 'text-accent' },
        { label: wonLabel, value: number(data.kpis.convertedLeads), hint: `${rupeesCompact(data.kpis.pipelineValue)} in pipeline`, icon: GraduationCap, tone: 'text-success' },
        { label: lostLabel, value: number(data.kpis.lostLeads), hint: 'closed without proceeding', icon: XCircle, tone: 'text-danger' },
        {
          label: 'Pending follow-ups',
          value: number(data.kpis.pendingFollowUps),
          hint: data.kpis.overdueFollowUps ? `${data.kpis.overdueFollowUps} overdue` : 'nothing overdue',
          icon: CalendarClock,
          tone: data.kpis.overdueFollowUps ? 'text-warning' : 'text-fg',
        },
        { label: 'Conversion rate', value: percent(data.kpis.conversionRate), hint: 'converted ÷ total leads', icon: Percent, tone: 'text-accent' },
      ]
    : []

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-5 sm:p-8">
      <PageHeader
        title={`${greeting}${first ? `, ${first}` : ''}`}
        subtitle={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}
        actions={
                      <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus />
            New {config.terminology.lead}
          </Button>
        }
      />

      <div className="mt-6 grid grid-cols-1 min-[360px]:grid-cols-2 gap-3 md:grid-cols-4">
        {isLoading || !data
          ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-[104px] rounded-card" />)
          : kpis.map((kpi) => (
              <Card key={kpi.label} className="flex h-[104px] flex-col justify-between p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[12.5px] text-muted">{kpi.label}</p>
                  <kpi.icon className={cx('size-4', kpi.tone)} />
                </div>
                <div>
                  <p className="text-[25px] font-semibold tracking-[-0.02em] tabular-nums">{kpi.value}</p>
                  <p className="mt-0.5 truncate text-[11.5px] text-faint">{kpi.hint}</p>
                </div>
              </Card>
            ))}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Enquiry flow</h2>
            <span className="text-[12.5px] text-faint">New enquiries, last 8 weeks</span>
          </div>
          <div className="mt-4">
            {data ? <AreaChart data={data.trend.map((t) => ({ label: t.label, value: t.leads }))} format={(v) => `${v} enquiries`} /> : <Skeleton className="h-[220px]" />}
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Pipeline overview</h2>
            <Link to="/pipeline" className="text-[12.5px] text-muted hover:text-fg">
              Open board
            </Link>
          </div>
          <div className="mt-5">
            {data ? (
              <FunnelBars
                total={data.kpis.totalLeads}
                data={data.funnel.map((f) => ({ label: config.stages.find((s) => s.key === f.stage)?.label ?? f.stage, count: f.count }))}
              />
            ) : (
              <Skeleton className="h-[200px]" />
            )}
          </div>
        </Card>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Lead sources</h2>
            <Link to="/analytics" className="text-[12.5px] text-muted hover:text-fg">
              Analytics
            </Link>
          </div>
          <div className="mt-4">
            {data ? (
              <BarList
                data={data.sources.slice(0, 5).map((s) => ({ label: s.source, value: s.count, hint: percent(s.rate) }))}
              />
            ) : (
              <Skeleton className="h-[160px]" />
            )}
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">{config.terminology.staffPlural.charAt(0).toUpperCase() + config.terminology.staffPlural.slice(1)} performance</h2>
            <Link to="/counsellors" className="text-[12.5px] text-muted hover:text-fg">
              Team
            </Link>
          </div>
          <ul className="mt-3 divide-y divide-line">
            {data?.counsellorPerformance.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-2.5">
                <Avatar name={c.name} hue={c.hue} size={28} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium">{c.name}</p>
                  <p className="text-[11.5px] text-faint">
                    {c.converted} of {c.leads} {wonLabel.toLowerCase()}
                  </p>
                </div>
                <span className="text-[12.5px] font-medium tabular-nums">{percent(c.rate)}</span>
              </li>
            ))}
            {data && data.counsellorPerformance.length === 0 && <li className="py-6 text-center text-[12.5px] text-faint">No counsellors yet</li>}
          </ul>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Up next</h2>
            <Link to="/followups" className="text-[12.5px] text-muted hover:text-fg">
              Follow-ups
            </Link>
          </div>
          <ul className="mt-3 divide-y divide-line">
            {data?.upcomingFollowUps.map((f) => {
              const due = dueLabel(f.dueAt)
              return (
                <li key={f.id} className="flex items-center gap-3 py-2.5">
                  <Checkbox aria-label="Complete follow-up" checked={Boolean(f.doneAt)} onChange={(e) => toggleFollowUp.mutate({ id: f.id, done: e.target.checked })} />
                  <div className="min-w-0 flex-1">
                    <Link to={`/leads?lead=${f.leadId}`} className="block truncate text-[13px] font-medium hover:underline">
                      {f.studentName ?? 'Student'}
                    </Link>
                    <p className="truncate text-[11.5px] text-faint">{f.note ?? f.channel.replace('_', ' ')}</p>
                  </div>
                  <Badge tone={due.tone === 'muted' ? 'neutral' : due.tone}>{due.label}</Badge>
                </li>
              )
            })}
            {data && data.upcomingFollowUps.length === 0 && (
              <li className="flex flex-col items-center py-8 text-[12.5px] text-muted">
                <Check className="mb-1 size-4 text-success" />
                All caught up
              </li>
            )}
          </ul>
        </Card>
      </div>

      <Card className="mt-3 overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-5">
          <h2 className="text-[14px] font-semibold">Recent {config.terminology.leadPlural}</h2>
          <Link to="/leads" className="inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-fg">
            All leads <ArrowRight className="size-3.5" />
          </Link>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="h-9 border-y border-line bg-bg/60 text-[12px] text-muted">
                <th className="px-5 font-medium">{config.labels.personName}</th>
                <th className="hidden px-4 font-medium sm:table-cell">{config.labels.course}</th>
                <th className="hidden px-4 font-medium md:table-cell">Source</th>
                <th className="px-4 font-medium">Stage</th>
                <th className="hidden px-4 font-medium lg:table-cell">{config.terminology.staff.charAt(0).toUpperCase() + config.terminology.staff.slice(1)}</th>
                <th className="px-5 text-right font-medium">Fee</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data?.recentLeads.map((lead) => (
                <tr key={lead.id} className="h-12 transition-colors hover:bg-surface-2/60">
                  <td className="px-5">
                    <Link to={`/leads?lead=${lead.id}`} className="block truncate font-medium hover:underline">
                      {lead.studentName}
                    </Link>
                  </td>
                  <td className="hidden truncate px-4 text-muted sm:table-cell">{lead.course ?? '—'}</td>
                  <td className="hidden px-4 text-muted md:table-cell">{lead.source}</td>
                  <td className="px-4">
                    <StageBadge stage={lead.stage} />
                  </td>
                  <td className="hidden truncate px-4 text-muted lg:table-cell">{lead.counsellorName ?? 'Unassigned'}</td>
                  <td className="px-5 text-right tabular-nums">{lead.feeValue ? rupees(lead.feeValue) : '—'}</td>
                </tr>
              ))}
              {data && data.recentLeads.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-[13px] text-muted">
                    No {config.terminology.leadPlural} yet. Add the first one.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <LeadForm open={creating} onClose={() => setCreating(false)} />
    </div>
  )
}
