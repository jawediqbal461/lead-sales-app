import React from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { LayoutDashboard, Megaphone, Users, FileText, MessageSquare, Mail, Zap, LogOut } from 'lucide-react'
import { clearToken } from '../../api/client'

const navItems = [
  { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/campaigns', icon: Megaphone, label: 'Campaigns' },
  { to: '/leads', icon: Users, label: 'Lead Audit' },
  { to: '/copy', icon: FileText, label: 'Copy Preview' },
  { to: '/replies', icon: MessageSquare, label: 'Reply Queue' },
  { to: '/inboxes', icon: Mail, label: 'Inbox Health' },
]

export function Sidebar() {
  const navigate = useNavigate()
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
        {navItems.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
                isActive
                  ? 'bg-brand-600 text-white'
                  : 'text-gray-400 hover:bg-gray-800 hover:text-white'
              }`
            }
          >
            <Icon size={16} />
            {label}
          </NavLink>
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
