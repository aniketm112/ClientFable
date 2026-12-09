import {
  BarChart3,
  BookOpenCheck,
  Building2,
  CalendarClock,
  CheckSquare,
  Columns3,
  Contact,
  CreditCard,
  Handshake,
  LayoutDashboard,
  Menu as MenuIcon,
  MessageCircle,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCog,
  Users,
  X,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'

import { useMe, useWorkspaceConfig } from '../lib/api'
import { cx } from '../lib/cx'
import { BRAND } from '../lib/brand'
import { BrandLockup, BrandMark } from './Brand'
import { CommandPalette } from './CommandPalette'
import { Avatar } from './ui'

const navClass = (isActive: boolean) =>
  cx(
    'flex h-9 items-center gap-2.5 rounded-control px-2.5 text-[13.5px] font-medium transition-colors',
    isActive ? 'bg-surface text-fg shadow-card' : 'text-muted hover:bg-raised/60 hover:text-fg',
  )

export function Shell() {
  const { data: me } = useMe()
  const config = useWorkspaceConfig()
  const cap = (value: string) => value.charAt(0).toUpperCase() + value.slice(1)
  const groups = [
    {
      label: 'Workspace',
      links: [
        { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
        { to: '/leads', label: cap(config.terminology.leadPlural), icon: Users },
        { to: '/pipeline', label: 'Pipeline', icon: Columns3 },
        { to: '/followups', label: 'Follow-ups', icon: CalendarClock },
      ],
    },
    {
      label: 'Relationships',
      links: [
        { to: '/contacts', label: 'Contacts', icon: Contact },
        { to: '/companies', label: 'Companies', icon: Building2 },
        { to: '/deals', label: 'Deals', icon: Handshake },
        { to: '/tasks', label: 'Tasks', icon: CheckSquare },
      ],
    },
    {
      label: 'Team & insight',
      links: [
        { to: '/counsellors', label: cap(config.terminology.staffPlural), icon: UserCog },
        { to: '/analytics', label: 'Analytics', icon: BarChart3 },
      ],
    },
    {
      label: 'Intelligence',
      links: [
        { to: '/assistant', label: 'FAQ Assistant', icon: Sparkles },
        { to: '/faq', label: 'FAQ manager', icon: BookOpenCheck },
        { to: '/whatsapp', label: 'WhatsApp', icon: MessageCircle },
        { to: '/billing', label: 'Plan & usage', icon: CreditCard },
      ],
    },
  ]
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()

  useEffect(() => setMobileOpen(false), [location.pathname])

  // Keep the page behind the mobile drawer from scrolling while it is open.
  useEffect(() => {
    if (!mobileOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [mobileOpen])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

  const sidebar = (
    <div className="flex h-full flex-col px-3 py-3">
      <div className="flex min-w-0 items-center gap-2.5 px-2">
        <BrandMark imgClassName="size-9" />
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-bold leading-tight tracking-tight text-navy">{BRAND.name}</span>
          <span className="flex items-center gap-1 truncate text-[11.5px] text-faint">
            <span className="truncate">{me?.workspace.name ?? 'Admissions CRM'}</span>
            {me?.workspace.mode === 'demo' && (
              <span className="shrink-0 rounded-[5px] bg-warning-soft px-1 text-[10px] font-medium text-warning" title="Contains fictional sample data">
                Sample
              </span>
            )}
          </span>
        </span>
      </div>

      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        className="mt-4 flex h-9 items-center gap-2 rounded-control border border-line-strong bg-surface px-2.5 text-[13px] text-muted shadow-[0_1px_1px_rgb(20_20_24/0.04)] transition-colors hover:bg-surface-2"
      >
        <Search className="size-4" />
        <span className="flex-1 text-left">Search</span>
        <kbd className="rounded-[6px] border border-line bg-bg px-1.5 py-0.5 font-sans text-[11px] text-faint">{isMac ? '⌘' : 'Ctrl'} K</kbd>
      </button>

      <nav className="mt-4 flex flex-col gap-4">
        {groups.map((group) => (
          <div key={group.label}>
            <p className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-faint">{group.label}</p>
            <div className="flex flex-col gap-0.5">
              {group.links.map(({ to, label, icon: Icon, end }) => (
                <NavLink key={to} to={to} end={end} className={({ isActive }) => navClass(isActive)}>
                  <Icon className="size-4" />
                  {label}
                  {label === 'WhatsApp' && <span className="round ml-auto size-1.5 bg-warning" title="Not connected" />}
                </NavLink>
              ))}
            </div>
          </div>
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-0.5 pt-4">
        {me?.platformRole === 'super_admin' && (
          <NavLink to="/platform" className={({ isActive }) => navClass(isActive)}>
            <ShieldCheck className="size-4" />
            Platform admin
          </NavLink>
        )}
        <NavLink to="/settings" className={({ isActive }) => navClass(isActive)}>
          <Settings className="size-4" />
          Settings
        </NavLink>
        {me && (
          <NavLink to="/settings" className="mt-1 flex items-center gap-2.5 rounded-control px-2 py-2 transition-colors hover:bg-raised/60">
            <Avatar name={me.user.name ?? me.user.email ?? 'You'} hue={210} src={me.user.picture} size={28} />
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-medium">{me.user.name ?? 'Signed in'}</span>
              {me.user.email && <span className="block truncate text-[11.5px] text-faint">{me.user.email}</span>}
            </span>
          </NavLink>
        )}
      </div>
    </div>
  )

  return (
    <div className="flex h-full">
      <aside className="hidden w-[236px] shrink-0 lg:block">{sidebar}</aside>

      {/* Mobile top bar: menu button, then brand, then search. The wordmark
          hides on very narrow screens so nothing overlaps. */}
      <div className="fixed inset-x-0 top-0 z-30 flex h-12 items-center gap-2 border-b border-line bg-bg/90 px-3 backdrop-blur lg:hidden">
        <button type="button" aria-label="Open menu" aria-expanded={mobileOpen} onClick={() => setMobileOpen(true)} className="grid size-10 shrink-0 place-items-center rounded-control">
          <MenuIcon className="size-5" />
        </button>
        <BrandLockup tone="light" symbolClassName="size-8" className="min-w-0 flex-1 justify-center" />
        <button type="button" aria-label="Search" onClick={() => setPaletteOpen(true)} className="grid size-10 shrink-0 place-items-center rounded-control">
          <Search className="size-5" />
        </button>
      </div>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden" onClick={() => setMobileOpen(false)}>
          <div className="absolute inset-0 bg-fg/20" />
          <aside className="absolute inset-y-0 left-0 w-[min(280px,calc(100vw-48px))] bg-bg shadow-dialog" onClick={(e) => e.stopPropagation()}>
            <button type="button" aria-label="Close menu" onClick={() => setMobileOpen(false)} className="absolute right-3 top-3 z-10 grid size-10 place-items-center rounded-control">
              <X className="size-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}

      <main className="min-w-0 flex-1 pt-12 lg:p-2 lg:pl-0 lg:pt-2">
        <div className="scrollbar-thin h-full overflow-y-auto bg-surface lg:rounded-card lg:border lg:border-line">
          <Outlet />
        </div>
      </main>

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
    </div>
  )
}
