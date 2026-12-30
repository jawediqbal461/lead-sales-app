import React from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Sidebar } from './components/layout/Sidebar'
import { Dashboard } from './pages/Dashboard'
import { CampaignWizard } from './pages/CampaignWizard'
import { LeadAudit } from './pages/LeadAudit'
import { CopyPreview } from './pages/CopyPreview'
import { ReplyQueue } from './pages/ReplyQueue'
import { InboxHealth } from './pages/InboxHealth'
import { Login } from './pages/Login'
import { CampaignPicker } from './pages/CampaignPicker'
import { isAuthenticated } from './api/client'

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  if (!isAuthenticated()) return <Navigate to="/login" replace />
  return <>{children}</>
}

function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen bg-gray-50">
      <Sidebar />
      <main className="flex-1 overflow-y-auto">{children}</main>
    </div>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route
          path="/*"
          element={
            <ProtectedRoute>
              <AppShell>
                <Routes>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/campaigns" element={<Dashboard />} />
                  <Route path="/campaigns/new" element={<CampaignWizard />} />
                  <Route path="/campaigns/:id" element={<LeadAudit />} />
                  <Route path="/campaigns/:id/copy" element={<CopyPreview />} />
                  <Route path="/leads" element={<CampaignPicker title="Lead Audit" suffix="" />} />
                  <Route path="/copy" element={<CampaignPicker title="Copy Preview" suffix="/copy" />} />
                  <Route path="/replies" element={<ReplyQueue />} />
                  <Route path="/inboxes" element={<InboxHealth />} />
                </Routes>
              </AppShell>
            </ProtectedRoute>
          }
        />
      </Routes>
    </BrowserRouter>
  )
}
