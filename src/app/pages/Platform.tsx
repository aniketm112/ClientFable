import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Building2, CheckCircle2, Clock3, LogOut, Plus, ShieldAlert, ShieldCheck, Users2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Badge, Button, Card, EmptyState, Field, Input, Select, Skeleton, useToast } from '../components/ui'
import { Dialog } from '../components/ui'
import { activeWorkspaceId, api, selectWorkspace, useMe } from '../lib/api'
import { BrandLockup } from '../components/Brand'
import { BRAND } from '../lib/brand'
import { WORKSPACE_INDUSTRIES, type WorkspaceStatus } from '../../shared/types'

interface Overview {
  workspaces: number
  activeWorkspaces: number
  pendingWorkspaces: number
  suspendedWorkspaces: number
  users: number
  leads: number
  subscriptions: { active: number; pastDue: number; cancelled: number; mrr: number; billingConfigured: boolean }
}

interface PlatformWorkspace {
  id: string
  name: string
  industry: string
  status: WorkspaceStatus
  plan: string
  mode: string
  members: number
  leads: number
  pendingInvites: number
  createdAt: number
}

interface PlatformUser {
  sub: string
  name: string | null
  email: string | null
  platformRole: string
  status: string
  memberships: number
  createdAt: number
  lastSeenAt: number
}

interface AuditRow {
  id: string
  workspaceId: string | null
  actorSub: string
  actorEmail: string | null
  action: string
  target: string | null
  detail: string | null
  createdAt: number
}

const industryLabel = (key: string) => WORKSPACE_INDUSTRIES.find((entry) => entry.key === key)?.label ?? key
const shortDate = (value: number | null) =>
  value ? new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'

export function Platform() {
  const { data: me } = useMe()
  const toast = useToast()
  const client = useQueryClient()
  const [tab, setTab] = useState<'businesses' | 'users' | 'audit' | 'health'>('businesses')
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ name: '', industry: 'education', adminEmail: '' })

  const overview = useQuery({ queryKey: ['platform-overview'], queryFn: () => api<Overview>('/platform/overview') })
  const workspaces = useQuery({ queryKey: ['platform-workspaces'], queryFn: () => api<{ items: PlatformWorkspace[] }>('/platform/workspaces') })
  const users = useQuery({ queryKey: ['platform-users'], queryFn: () => api<{ items: PlatformUser[] }>('/platform/users') })
  const audit = useQuery({
    queryKey: ['platform-audit', activeWorkspaceId()],
    queryFn: () => api<{ items: AuditRow[] }>(`/platform/audit${activeWorkspaceId() ? `?workspaceId=${activeWorkspaceId()}` : ''}`),
    enabled: tab === 'audit',
  })
  const health = useQuery({
    queryKey: ['auth-status'],
    queryFn: () => api<{ mode: string; database: boolean; files: boolean }>('/auth/status'),
  })

  async function refresh() {
    await Promise.all([
      client.invalidateQueries({ queryKey: ['platform-overview'] }),
      client.invalidateQueries({ queryKey: ['platform-workspaces'] }),
      client.invalidateQueries({ queryKey: ['platform-users'] }),
      client.invalidateQueries({ queryKey: ['platform-audit'] }),
    ])
  }

  async function setStatus(workspace: PlatformWorkspace, status: WorkspaceStatus) {
    try {
      await api(`/platform/workspaces/${workspace.id}`, { method: 'PATCH', json: { status } })
      await refresh()
      toast(`${workspace.name} ${status === 'suspended' ? 'suspended' : status === 'active' ? 'reactivated' : 'marked pending'}`)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not update the business', 'danger')
    }
  }

  async function createBusiness() {
    try {
      await api('/platform/workspaces', { method: 'POST', json: form })
      await refresh()
      setCreating(false)
      setForm({ name: '', industry: 'education', adminEmail: '' })
      toast('Business created and admin invited')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not create the business', 'danger')
    }
  }

  async function toggleUser(user: PlatformUser) {
    try {
      await api(`/platform/users/${user.sub}`, { method: 'PATCH', json: { status: user.status === 'active' ? 'suspended' : 'active' } })
      await refresh()
      toast(user.status === 'active' ? 'User suspended' : 'User reactivated')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Could not update the user', 'danger')
    }
  }

  const stats = overview.data
  const tabs = [
    { key: 'businesses', label: 'Businesses' },
    { key: 'users', label: 'Users' },
    { key: 'audit', label: 'Audit & security' },
    { key: 'health', label: 'Platform health' },
  ] as const

  return (
    <main className="min-h-full bg-bg">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center gap-3 px-5 py-3 sm:px-8">
          <BrandLockup tone="light" symbolClassName="size-9" wordmark="always" />
          <span className="hidden shrink-0 items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent sm:inline-flex">
            <ShieldCheck className="size-3.5" /> Platform
          </span>
          <div className="min-w-0">
            <p className="text-[14px] font-semibold leading-tight">Platform administration</p>
            <p className="truncate text-[11.5px] text-faint">Super admin · {me?.user.email ?? me?.user.name ?? 'signed in'}</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/" className="text-[12.5px] font-medium text-muted hover:text-fg">
              Back to my workspace
            </Link>
            {me?.capabilities.auth === 'freebuff' ? (
              <form method="post" action="/auth/freebuff/signout">
                <input type="hidden" name="returnTo" value="/" />
                <Button size="sm" type="submit">
                  <LogOut /> Sign out
                </Button>
              </form>
            ) : (
              <Badge tone="warning">Development admin</Badge>
            )}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1180px] px-4 py-5 sm:p-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[24px] font-semibold tracking-tight">Platform overview</h1>
            <p className="mt-1 text-[13px] text-muted">Every business on this {BRAND.name} installation. Billing is not connected, so revenue is not reported.</p>
          </div>
          <Button variant="primary" onClick={() => setCreating(true)}>
            <Plus /> New business
          </Button>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
          {overview.isLoading || !stats
            ? Array.from({ length: 6 }).map((_, index) => <Skeleton key={index} className="h-[86px] rounded-card" />)
            : [
                { label: 'Businesses', value: stats.workspaces, icon: Building2 },
                { label: 'Active', value: stats.activeWorkspaces, icon: CheckCircle2 },
                { label: 'Pending', value: stats.pendingWorkspaces, icon: Clock3 },
                { label: 'Suspended', value: stats.suspendedWorkspaces, icon: ShieldAlert },
                { label: 'Users', value: stats.users, icon: Users2 },
                { label: 'Records', value: stats.leads, icon: ArrowRight },
              ].map((stat) => (
                <Card key={stat.label} className="flex h-[86px] flex-col justify-between p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-[12px] text-muted">{stat.label}</p>
                    <stat.icon className="size-4 text-faint" />
                  </div>
                  <p className="text-[22px] font-semibold tabular-nums tracking-tight">{stat.value}</p>
                </Card>
              ))}
        </div>

        <div className="mt-5 flex gap-1 overflow-x-auto border-b border-line">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`h-9 shrink-0 rounded-t-[8px] px-3 text-[13px] font-medium transition-colors ${
                tab === item.key ? 'border-b-2 border-fg text-fg' : 'text-muted hover:text-fg'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'businesses' && (
          <Card className="mt-4 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="h-10 border-b border-line bg-bg/60 text-[12px] text-muted">
                    <th className="px-4 font-medium">Business</th>
                    <th className="hidden px-4 font-medium sm:table-cell">Industry</th>
                    <th className="px-4 font-medium">Status</th>
                    <th className="hidden px-4 text-right font-medium md:table-cell">Users</th>
                    <th className="hidden px-4 text-right font-medium md:table-cell">Records</th>
                    <th className="hidden px-4 font-medium lg:table-cell">Created</th>
                    <th className="px-4 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {workspaces.data?.items.map((workspace) => (
                    <tr key={workspace.id} className="h-14">
                      <td className="px-4">
                        <p className="font-medium">{workspace.name}</p>
                        <p className="text-[11.5px] text-faint">
                          {workspace.mode === 'demo' ? 'Sample workspace' : workspace.mode === 'uninitialized' ? 'Onboarding not finished' : 'Live workspace'}
                          {workspace.pendingInvites ? ` · ${workspace.pendingInvites} pending invite` : ''}
                        </p>
                      </td>
                      <td className="hidden px-4 text-muted sm:table-cell">{industryLabel(workspace.industry)}</td>
                      <td className="px-4">
                        <Badge tone={workspace.status === 'active' ? 'success' : workspace.status === 'suspended' ? 'danger' : 'warning'} dot>
                          {workspace.status}
                        </Badge>
                      </td>
                      <td className="hidden px-4 text-right tabular-nums text-muted md:table-cell">{workspace.members}</td>
                      <td className="hidden px-4 text-right tabular-nums text-muted md:table-cell">{workspace.leads}</td>
                      <td className="hidden px-4 text-muted lg:table-cell">{shortDate(workspace.createdAt)}</td>
                      <td className="px-4">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" onClick={() => selectWorkspace(workspace.id)}>
                            Open
                          </Button>
                          <Button size="sm" variant={workspace.status === 'suspended' ? 'primary' : 'ghost'} onClick={() => setStatus(workspace, workspace.status === 'suspended' ? 'active' : 'suspended')}>
                            {workspace.status === 'suspended' ? 'Reactivate' : 'Suspend'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {workspaces.data && workspaces.data.items.length === 0 && (
              <EmptyState icon={<Building2 />} title="No businesses yet" description="Create the first business and invite its Business Admin." />
            )}
          </Card>
        )}

        {tab === 'users' && (
          <Card className="mt-4 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="h-10 border-b border-line bg-bg/60 text-[12px] text-muted">
                    <th className="px-4 font-medium">User</th>
                    <th className="hidden px-4 font-medium sm:table-cell">Email</th>
                    <th className="hidden px-4 text-right font-medium md:table-cell">Workspaces</th>
                    <th className="px-4 font-medium">Platform role</th>
                    <th className="px-4 font-medium">Status</th>
                    <th className="hidden px-4 font-medium lg:table-cell">Last seen</th>
                    <th className="px-4 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {users.data?.items.map((user) => (
                    <tr key={user.sub} className="h-14">
                      <td className="px-4 font-medium">{user.name ?? '—'}</td>
                      <td className="hidden px-4 text-muted sm:table-cell">{user.email ?? '—'}</td>
                      <td className="hidden px-4 text-right tabular-nums text-muted md:table-cell">{user.memberships}</td>
                      <td className="px-4">
                        <Badge tone={user.platformRole === 'super_admin' ? 'accent' : 'neutral'}>{user.platformRole === 'super_admin' ? 'Super admin' : 'Member'}</Badge>
                      </td>
                      <td className="px-4">
                        <Badge tone={user.status === 'active' ? 'success' : 'danger'} dot>
                          {user.status}
                        </Badge>
                      </td>
                      <td className="hidden px-4 text-muted lg:table-cell">{shortDate(user.lastSeenAt)}</td>
                      <td className="px-4 text-right">
                        <Button size="sm" onClick={() => toggleUser(user)} disabled={user.sub === me?.user.sub}>
                          {user.status === 'active' ? 'Suspend' : 'Reactivate'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {tab === 'audit' && (
          <Card className="mt-4 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="h-10 border-b border-line bg-bg/60 text-[12px] text-muted">
                    <th className="px-4 font-medium">When</th>
                    <th className="px-4 font-medium">Action</th>
                    <th className="hidden px-4 font-medium sm:table-cell">Actor</th>
                    <th className="hidden px-4 font-medium md:table-cell">Workspace</th>
                    <th className="hidden px-4 font-medium lg:table-cell">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {audit.data?.items.map((row) => (
                    <tr key={row.id} className="h-12">
                      <td className="px-4 whitespace-nowrap text-muted">{shortDate(row.createdAt)}</td>
                      <td className="px-4 font-medium">{row.action}</td>
                      <td className="hidden px-4 text-muted sm:table-cell">{row.actorEmail ?? row.actorSub}</td>
                      <td className="hidden px-4 font-mono text-[11.5px] text-faint md:table-cell">{row.workspaceId ?? '—'}</td>
                      <td className="hidden max-w-[280px] truncate px-4 text-muted lg:table-cell">{row.detail ?? row.target ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {audit.data && audit.data.items.length === 0 && (
              <EmptyState icon={<ShieldCheck />} title="No audit entries yet" description="Invitations, role changes, suspensions and platform access appear here." />
            )}
          </Card>
        )}

        {tab === 'health' && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {[
              ['Database (D1)', health.data?.database, 'Worker DB binding'],
              ['File storage (R2)', health.data?.files, 'Worker FILES binding'],
              ['Authentication', health.data?.mode === 'freebuff', health.data?.mode === 'freebuff' ? 'Sign in with Freebuff' : `Mode: ${health.data?.mode ?? 'unknown'}`],
              ['Billing', false, 'No payment provider connected'],
            ].map(([label, ok, detail]) => (
              <Card key={String(label)} className="flex items-center gap-3 p-4">
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium">{String(label)}</span>
                  <span className="block truncate text-[12px] text-faint">{String(detail)}</span>
                </span>
                <Badge tone={ok ? 'success' : 'neutral'} dot>
                  {ok ? 'Connected' : 'Not connected'}
                </Badge>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Dialog
        open={creating}
        onClose={() => setCreating(false)}
        title="Create a business"
        description="The workspace starts empty. Its Business Admin is invited by email and completes setup after signing in."
        width={480}
        footer={
          <>
            <Button onClick={() => setCreating(false)}>Cancel</Button>
            <Button variant="primary" onClick={createBusiness} disabled={!form.name.trim()}>
              Create business
            </Button>
          </>
        }
      >
        <div className="grid gap-3">
          <Field label="Business name">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} maxLength={60} placeholder="Sunrise Academy" />
          </Field>
          <Field label="Industry">
            <Select value={form.industry} onChange={(e) => setForm({ ...form, industry: e.target.value })}>
              {WORKSPACE_INDUSTRIES.map((industry) => (
                <option key={industry.key} value={industry.key}>
                  {industry.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Business Admin email">
            <Input type="email" value={form.adminEmail} onChange={(e) => setForm({ ...form, adminEmail: e.target.value })} placeholder="owner@business.in" />
          </Field>
          <p className="text-[12px] text-faint">No email is sent yet: the admin must sign in with this address. Messaging is a later milestone.</p>
        </div>
      </Dialog>
    </main>
  )
}
