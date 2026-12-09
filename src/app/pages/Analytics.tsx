import { Download, GraduationCap, IndianRupee, Percent, Target, TrendingUp, XCircle } from 'lucide-react'
import { Link } from 'react-router'

import { AreaChart, BarList, FunnelBars } from '../components/charts'
import { Avatar, Badge, Button, Card, PageHeader, Skeleton } from '../components/ui'
import { useAnalytics, useWorkspaceConfig } from '../lib/api'
import { cx } from '../lib/cx'
import { number, percent, rupees, rupeesCompact } from '../lib/format'
import type { Analytics as AnalyticsData, WorkspaceConfig } from '../../shared/types'

function exportCsv(data: AnalyticsData, config: WorkspaceConfig) {  // Same figures the page renders: totals, monthly trend, stages, sources,
  // counsellors and demand breakdowns all come from the one /analytics payload.
  const rows: Array<Array<string | number>> = [['Section', 'Name', 'Leads', 'Converted', 'Lost', 'Rate', 'Overdue follow-ups', 'Value']]
  rows.push(['Totals', 'All records', data.totals.leads, data.totals.converted, data.totals.lost, `${Math.round(data.totals.conversionRate * 100)}%`, '', ''])
  rows.push(['Totals', 'Average fee', '', '', '', '', '', data.totals.avgFee])
  rows.push(['Totals', 'Pipeline value', '', '', '', '', '', data.totals.pipelineValue])
  for (const month of data.monthly) rows.push(['Month', month.label, month.leads, month.converted, '', '', '', ''])
  for (const source of data.sources) rows.push(['Source', source.source, source.count, source.converted, source.lost, `${Math.round(source.rate * 100)}%`, '', ''])
  for (const counsellor of data.counsellors) rows.push([config.terminology.staff, counsellor.name, counsellor.leads, counsellor.converted, '', `${Math.round(counsellor.rate * 100)}%`, counsellor.overdueFollowUps, ''])
  for (const stage of data.stages) rows.push(['Stage', config.stages.find((s) => s.key === stage.stage)?.label ?? stage.stage, stage.count, '', '', '', '', ''])
  for (const course of data.courses) rows.push([config.labels.course, course.course, course.count, '', '', '', '', ''])
  for (const city of data.cities) rows.push(['City', city.city, city.count, '', '', '', '', ''])
  const csv = rows.map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'clientfable-analytics.csv'
  link.click()
  URL.revokeObjectURL(url)
}

export function Analytics() {
  const { data, isLoading } = useAnalytics()
  const config = useWorkspaceConfig()
  const wonLabel = config.stages.find((stage) => stage.kind === 'won')?.label ?? 'Converted'
  const lostLabel = config.stages.find((stage) => stage.kind === 'lost')?.label ?? 'Lost'
  const cap = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)

  return (
    <div className="mx-auto max-w-[1280px] px-4 py-5 sm:p-8">
      <PageHeader
        title="Analytics"
        subtitle="Where enquiries come from, how they convert and who is closing them."
        actions={
          <Button onClick={() => data && exportCsv(data, config)} disabled={!data}>
            <Download /> Export CSV
          </Button>
        }
      />

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-6">
        {isLoading || !data
          ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-[96px] rounded-card" />)
          : [
              { label: `Total ${config.terminology.leadPlural}`, value: number(data.totals.leads), icon: Target, hint: 'all records' },
              { label: 'Conversion rate', value: percent(data.totals.conversionRate), icon: Percent, hint: `${wonLabel.toLowerCase()} ÷ total` },
              { label: wonLabel, value: number(data.totals.converted), icon: GraduationCap, hint: 'closed as won' },
              { label: lostLabel, value: number(data.totals.lost), icon: XCircle, hint: 'closed without proceeding' },
              { label: 'Average fee', value: rupeesCompact(data.totals.avgFee), icon: IndianRupee, hint: `${wonLabel.toLowerCase()} records` },
              { label: 'Pipeline value', value: rupeesCompact(data.totals.pipelineValue), icon: TrendingUp, hint: 'open enquiries' },
            ].map((kpi) => (
              <Card key={kpi.label} className="flex h-[96px] flex-col justify-between p-4">
                <div className="flex items-center justify-between">
                  <p className="text-[12px] text-muted">{kpi.label}</p>
                  <kpi.icon className="size-4 text-faint" />
                </div>
                <div>
                  <p className="text-[21px] font-semibold tracking-[-0.02em] tabular-nums">{kpi.value}</p>
                  <p className="truncate text-[11px] text-faint">{kpi.hint}</p>
                </div>
              </Card>
            ))}
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Enquiries received</h2>
            <span className="text-[12.5px] text-faint">Last 6 months</span>
          </div>
          <div className="mt-4">
            {data ? (
              <>
                <AreaChart data={data.monthly.map((m) => ({ label: m.label, value: m.leads }))} format={(v) => `${v} enquiries`} />
                {data.totals.leads === 0 && <p className="mt-2 text-center text-[12.5px] text-muted">No enquiries recorded yet — the chart fills in as leads arrive.</p>}
              </>
            ) : (
              <Skeleton className="h-[220px]" />
            )}
          </div>
        </Card>
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Conversions by month</h2>
            <Link to="/pipeline" className="text-[12.5px] text-muted hover:text-fg">
              Pipeline
            </Link>
          </div>
          <div className="mt-4">
            {data ? (
              <BarList data={data.monthly.map((m) => ({ label: m.label, value: m.converted }))} tone="var(--color-success)" />
            ) : (
              <Skeleton className="h-[180px]" />
            )}
          </div>
          <p className="mt-4 border-t border-line pt-3 text-[12px] text-muted">
            {data ? `${data.totals.converted} ${wonLabel.toLowerCase()} from ${data.totals.leads} ${config.terminology.leadPlural} · average fee ${rupees(data.totals.avgFee)}` : ''}
          </p>
        </Card>
      </div>

      <div className="mt-3 grid gap-3 lg:grid-cols-2">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Lead sources</h2>
            <span className="text-[12.5px] text-faint">Enquiries and conversion</span>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="h-8 border-b border-line text-[11.5px] text-muted">
                  <th className="font-medium">Source</th>
                  <th className="text-right font-medium">Leads</th>
                  <th className="text-right font-medium">Joined</th>
                  <th className="w-[38%] px-3 font-medium">Conversion</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data?.sources.map((source) => (
                  <tr key={source.source} className="h-11">
                    <td className="truncate font-medium">{source.source}</td>
                    <td className="text-right tabular-nums text-muted">{source.count}</td>
                    <td className="text-right tabular-nums text-muted">{source.converted}</td>
                    <td className="px-3">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2">
                          <div className="h-full rounded-full bg-accent" style={{ width: `${source.rate * 100}%` }} />
                        </div>
                        <span className={cx('w-9 text-right text-[12px] tabular-nums', source.rate >= 0.35 ? 'font-medium text-success' : 'text-muted')}>
                          {percent(source.rate)}
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
                {data && data.sources.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-[12.5px] text-muted">
                      No source data yet
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-semibold">Pipeline distribution</h2>
            <Link to="/leads" className="text-[12.5px] text-muted hover:text-fg">
              Leads
            </Link>
          </div>
          <div className="mt-5">
            {data ? (
              <FunnelBars
                total={data.totals.leads}
                data={data.stages.map((s) => ({ label: config.stages.find((stage) => stage.key === s.stage)?.label ?? s.stage, count: s.count }))}
              />
            ) : (
              <Skeleton className="h-[200px]" />
            )}
          </div>
        </Card>
      </div>

      <Card className="mt-3 overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-5">
          <h2 className="text-[14px] font-semibold">{cap(config.terminology.staffPlural)} performance</h2>
          <Link to="/counsellors" className="text-[12.5px] text-muted hover:text-fg">
            Manage team
          </Link>
        </div>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="h-9 border-y border-line bg-bg/60 text-[12px] text-muted">
                <th className="px-5 font-medium">{cap(config.terminology.staff)}</th>
                <th className="px-4 text-right font-medium">Assigned</th>
                <th className="px-4 text-right font-medium">Converted</th>
                <th className="px-4 text-right font-medium">Rate</th>
                <th className="hidden px-4 text-right font-medium sm:table-cell">Open follow-ups</th>
                <th className="px-5 text-right font-medium">Overdue</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {data?.counsellors.map((c) => (
                <tr key={c.id} className="h-13">
                  <td className="px-5">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={c.name} hue={c.hue} size={28} />
                      <div className="min-w-0">
                        <p className="truncate font-medium">{c.name}</p>
                        <p className="truncate text-[11.5px] text-faint">{c.role}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 text-right tabular-nums text-muted">{c.leads}</td>
                  <td className="px-4 text-right tabular-nums text-muted">{c.converted}</td>
                  <td className="px-4 text-right">
                    <Badge tone={c.rate >= 0.35 ? 'success' : c.rate > 0 ? 'neutral' : 'neutral'}>{percent(c.rate)}</Badge>
                  </td>
                  <td className="hidden px-4 text-right tabular-nums text-muted sm:table-cell">{c.openFollowUps}</td>
                  <td className="px-5 text-right tabular-nums">
                    {c.overdueFollowUps > 0 ? <span className="font-medium text-danger">{c.overdueFollowUps}</span> : <span className="text-faint">0</span>}
                  </td>
                </tr>
              ))}
              {data && data.counsellors.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-[13px] text-muted">
                    Add {config.terminology.staffPlural} to see performance here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-[14px] font-semibold">{cap(config.terminology.coursePlural)} demand</h2>
          <p className="mb-4 text-[12.5px] text-muted">{cap(config.terminology.leadPlural)} by {config.terminology.course}</p>
          {data ? <BarList data={data.courses.map((c) => ({ label: c.course, value: c.count }))} /> : <Skeleton className="h-[160px]" />}
        </Card>
        <Card className="p-5">
          <h2 className="text-[14px] font-semibold">Where {config.terminology.leadPlural} come from</h2>
          <p className="mb-4 text-[12.5px] text-muted">By city</p>
          {data ? <BarList data={data.cities.map((c) => ({ label: c.city, value: c.count }))} tone="var(--color-info)" /> : <Skeleton className="h-[160px]" />}
        </Card>
      </div>
    </div>
  )
}
