import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router'

import { Shell } from './components/Shell'
import { BrandMark } from './components/Brand'
import { BRAND } from './lib/brand'
import { Spinner, ToastProvider } from './components/ui'
import { ApiError, useMe } from './lib/api'
import { Analytics } from './pages/Analytics'
import { Billing } from './pages/Billing'
import { Assistant } from './pages/Assistant'
import { Counsellors } from './pages/Counsellors'
import { Dashboard } from './pages/Dashboard'
import { FollowUps } from './pages/FollowUps'
import { Leads } from './pages/Leads'
import { Pipeline } from './pages/Pipeline'
import { Companies } from './pages/Companies'
import { CompanyDetail } from './pages/CompanyDetail'
import { ContactDetail } from './pages/ContactDetail'
import { Contacts } from './pages/Contacts'
import { Deals } from './pages/Deals'
import { Faq } from './pages/Faq'
import { Platform } from './pages/Platform'
import { PublicFaq } from './pages/PublicFaq'
import { Settings } from './pages/Settings'
import { PendingAccess, SetupNeeded, SignIn } from './pages/SignIn'
import { Setup } from './pages/Setup'
import { Tasks } from './pages/Tasks'
import { WhatsApp } from './pages/WhatsApp'

const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 15_000 } },
})

function Gate() {
  const me = useMe()
  const location = useLocation()
  if (me.isLoading) {
    return (
      <div className="grid h-full place-items-center" role="status" aria-label={`Loading ${BRAND.name}`}>
        <div className="flex flex-col items-center gap-3">
          <BrandMark tone="light" imgClassName="size-12" />
          <Spinner />
        </div>
      </div>
    )
  }
  if (me.error instanceof ApiError) {
    if (me.error.status === 401) return <SignIn />
    if (me.error.status === 403 && me.error.code === 'workspace_pending') return <PendingAccess message={me.error.message} />
    if (me.error.status === 503) return <SetupNeeded message={me.error.message} />
  }
  if (me.error) return <SetupNeeded message={me.error.message} />
  if (!me.data) return null
  // Platform administration is a separate surface: it does not require the
  // admin's own workspace to be onboarded, and it is never shown to a business
  // user (the server also refuses /api/platform/* without the platform role).
  if (location.pathname.startsWith('/platform')) {
    if (me.data.platformRole !== 'super_admin') return <Navigate to="/" replace />
    return (
      <Routes>
        <Route path="/platform" element={<Platform />} />
        <Route path="*" element={<Navigate to="/platform" replace />} />
      </Routes>
    )
  }
  if (!me.data.workspace.onboardedAt) {
    return (
      <Routes>
        <Route path="setup" element={<Setup />} />
        <Route path="*" element={<Navigate to="/setup" replace />} />
      </Routes>
    )
  }
  return (
    <Routes>
      <Route path="setup" element={<Setup />} />
      <Route element={<Shell />}>
        <Route index element={<Dashboard />} />
        <Route path="leads" element={<Leads />} />
        <Route path="contacts" element={<Contacts />} />
        <Route path="contacts/:id" element={<ContactDetail />} />
        <Route path="companies" element={<Companies />} />
        <Route path="companies/:id" element={<CompanyDetail />} />
        <Route path="deals" element={<Deals />} />
        <Route path="tasks" element={<Tasks />} />
        <Route path="pipeline" element={<Pipeline />} />
        <Route path="followups" element={<FollowUps />} />
        <Route path="counsellors" element={<Counsellors />} />
        <Route path="assistant" element={<Assistant />} />
        <Route path="faq" element={<Faq />} />
        <Route path="whatsapp" element={<WhatsApp />} />
        <Route path="analytics" element={<Analytics />} />
        <Route path="billing" element={<Billing />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

function PublicOrApp() {
  const location = useLocation()
  // The public FAQ page has no session and no workspace shell. It is matched
  // before the authenticated gate so a visitor is never asked to sign in.
  if (location.pathname.startsWith('/faq/')) {
    return (
      <Routes>
        <Route path="/faq/:slug" element={<PublicFaq />} />
      </Routes>
    )
  }
  return <Gate />
}

export function App() {
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <BrowserRouter>
          <PublicOrApp />
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  )
}
