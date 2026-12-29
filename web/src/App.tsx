import React from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { Sidebar } from './components/layout/Sidebar'
import { Dashboard } from './pages/Dashboard'
import { CampaignWizard } from './pages/CampaignWizard'
import { LeadAudit } from './pages/LeadAudit'
import { CopyPreview } from './pages/CopyPreview'
import { ReplyQueue } from './pages/ReplyQueue'
import { InboxHealth } from './pages/InboxHealth'

export default function App() {
  return (
    <BrowserRouter>
      <div className="flex min-h-screen bg-gray-50">
        <Sidebar />
        <main className="flex-1 overflow-y-auto">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/campaigns" element={<Dashboard />} />
            <Route path="/campaigns/new" element={<CampaignWizard />} />
            <Route path="/campaigns/:id" element={<LeadAudit />} />
            <Route path="/campaigns/:id/copy" element={<CopyPreview />} />
            <Route path="/leads" element={<LeadAudit />} />
            <Route path="/copy" element={<CopyPreview />} />
            <Route path="/replies" element={<ReplyQueue />} />
            <Route path="/inboxes" element={<InboxHealth />} />
          </Routes>
        </main>
      </div>
    </BrowserRouter>
  )
}
