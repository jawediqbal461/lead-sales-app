import React from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { LayoutDashboard, Megaphone, MessageSquare, Mail, Zap, LogOut, Palette } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { clearToken, getStats } from '../../api/client'
import { STEPS } from '../../lib/steps'

const linkClass = ({ isActive }: { isActive: boolean }) =>
  `flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
    isActive ? 'bg-brand-600 text-white' : 'text-gray-400 hover:bg-gray-800 hover:text-white'
  }`

const tools = [
  { to: '/replies', icon: MessageSquare, label: 'Reply Drafts' },
  { to: '/inboxes', icon: Mail, label: 'Inbox Health' },
  { to: '/brand', icon: Palette, label: 'Brand & Emails' },
]

export function Sidebar() {
  const navigate = useNavigate()
  const { data: stats } = useQuery<{ steps?: Record<string, number> }>({ queryKey: ['stats'], queryFn: getStats, refetchInterval: 10000 })
  const handleLogout = () => { clearToken(); navigate('/login') }
  return (
    <aside className="w-56 min-h-screen bg-gray-900 flex flex-col">
      <div className="p-5 border-b border-gray-700 flex items-center gap-2">
        <div className="w-8 h-8 bg-brand-500 rounded-lg flex items-center justify-center">
          <Zap size={16} className="text-white" />
        </div>
        <div>
          <div className="text-white font-semibold text-sm">LeadFlow</div>
          <div className="text-gray-400 text-xs">Sales Automation</div>
        </div>
      </div>
      <nav className="flex-1 p-3 space-y-1">
        <NavLink to="/" end className={linkClass}><LayoutDashboard size={16} />Dashboard</NavLink>
        <NavLink to="/campaigns" end className={linkClass}><Megaphone size={16} />Campaigns &amp; Offers</NavLink>
        <NavLink to="/campaigns/new" className={linkClass}><Zap size={16} />Find Leads with AI</NavLink>

        <div className="px-3 pt-4 pb-1 text-xs uppercase text-gray-500">Pipeline</div>
        {STEPS.map((step, i) => (
          <NavLink key={step.key} to={step.path} className={linkClass}>
            <span className="w-4 text-center text-xs">{step.key === 'closed' ? '×' : i + 1}</span>
            <span className="flex-1">{step.label}</span>
            <span className="text-xs">{stats?.steps?.[step.key] ?? ''}</span>
          </NavLink>
        ))}

        <div className="px-3 pt-4 pb-1 text-xs uppercase text-gray-500">Tools</div>
        {tools.map(({ to, icon: Icon, label }) => (
          <NavLink key={to} to={to} className={linkClass}><Icon size={16} />{label}</NavLink>
        ))}
      </nav>
      <div className="p-4 border-t border-gray-700 space-y-2">
        <button
          onClick={handleLogout}
          className="flex items-center gap-2 text-gray-400 hover:text-white text-xs w-full px-2 py-1 rounded hover:bg-gray-800 transition-colors"
        >
          <LogOut size={14} /> Sign Out
        </button>
        <div className="text-xs text-gray-600">v1.0.0</div>
      </div>
    </aside>
  )
}
