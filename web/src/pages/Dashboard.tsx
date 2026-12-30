import React, { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Users, Mail, MessageSquare, TrendingUp, CheckCircle, Target } from 'lucide-react'
import { StatsCard } from '../components/ui/StatsCard'
import { getCampaigns, getStats, api } from '../api/client'
import { Link } from 'react-router-dom'

interface Campaign {
  id: string
  name: string
  niche: string
  location: string
  status: string
  createdAt: string
  _count: { leads: number }
}

const statusColors: Record<string, string> = {
  DRAFT: 'bg-gray-100 text-gray-600',
  REVIEW_LEADS: 'bg-yellow-100 text-yellow-700',
  REVIEW_COPY: 'bg-orange-100 text-orange-700',
  ACTIVE: 'bg-green-100 text-green-700',
  PAUSED: 'bg-blue-100 text-blue-700',
  COMPLETED: 'bg-purple-100 text-purple-700',
}

const funnelStages = [
  { label: 'Found', key: 'total', color: 'bg-gray-300' },
  { label: 'Usable email', key: 'withEmail', color: 'bg-blue-300' },
  { label: 'Approved', key: 'approved', color: 'bg-indigo-300' },
  { label: 'Contacted', key: 'contacted', color: 'bg-yellow-300' },
  { label: 'Replied', key: 'replied', color: 'bg-orange-300' },
  { label: 'Positive', key: 'positive', color: 'bg-green-300' },
  { label: 'Booked', key: 'booked', color: 'bg-emerald-400' },
  { label: 'Converted', key: 'converted', color: 'bg-green-500' },
]

export function Dashboard() {
  const queryClient = useQueryClient()
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const { data: campaigns = [], isLoading } = useQuery({
    queryKey: ['campaigns'],
    queryFn: getCampaigns,
  })

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Delete campaign "${name}"? This will also delete all its leads.`)) return
    setDeletingId(id)
    try {
      await api.delete(`/campaigns/${id}`)
      queryClient.invalidateQueries({ queryKey: ['campaigns'] })
    } catch { alert('Failed to delete. Try again.') }
    finally { setDeletingId(null) }
  }

  const { data: stats } = useQuery<Record<string, number>>({ queryKey: ['stats'], queryFn: getStats, refetchInterval: 10000 })
  const n = (key: string) => stats?.[key] ?? 0

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Dashboard</h1>
          <p className="text-gray-500 text-sm mt-1">Your lead-to-sales pipeline overview</p>
        </div>
        <Link
          to="/campaigns/new"
          className="bg-brand-500 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-brand-600 transition-colors"
        >
          + New Campaign
        </Link>
      </div>

      {stats && stats.inboxes === 0 && (
        <div className="bg-yellow-50 border border-yellow-200 text-yellow-800 text-sm rounded-lg px-4 py-3">
          No active sending inbox, so no email can go out. <Link to="/inboxes" className="underline font-medium">Add your SMTP inbox</Link>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <StatsCard title="Total Leads" value={n('total')} icon={Users} />
        <StatsCard title="Good Fit" value={n('goodFit')} icon={Target} iconColor="text-emerald-500" />
        <StatsCard title="Contacted" value={n('contacted')} icon={Mail} iconColor="text-yellow-500" />
        <StatsCard title="Replied" value={n('replied')} icon={MessageSquare} iconColor="text-orange-500" />
        <StatsCard title="Positive Intent" value={n('positive')} icon={TrendingUp} iconColor="text-blue-500" />
        <StatsCard title="Converted" value={n('converted')} icon={CheckCircle} iconColor="text-green-500" />
      </div>

      {/* Funnel */}
      <div className="bg-white rounded-lg border border-gray-200 p-5">
        <h2 className="text-sm font-semibold text-gray-700 mb-4">Pipeline Funnel</h2>
        <div className="flex items-end gap-2 h-40">
          {funnelStages.map((stage) => (
            <div key={stage.key} className="flex-1 h-full flex flex-col justify-end items-center gap-1">
              <span className="text-xs font-semibold text-gray-700">{n(stage.key)}</span>
              <div className={`w-full rounded-t ${stage.color}`} style={{ height: `${Math.round((n(stage.key) / Math.max(1, n('total'))) * 70)}%`, minHeight: 2 }} />
              <span className="text-xs text-gray-500 text-center leading-tight">{stage.label}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Recent Campaigns */}
      <div className="bg-white rounded-lg border border-gray-200">
        <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-700">Recent Campaigns</h2>
          <Link to="/campaigns" className="text-xs text-brand-500 hover:underline">View all</Link>
        </div>
        {isLoading ? (
          <div className="p-8 text-center text-gray-400 text-sm">Loading...</div>
        ) : campaigns.length === 0 ? (
          <div className="p-8 text-center text-gray-400 text-sm">
            No campaigns yet.{' '}
            <Link to="/campaigns/new" className="text-brand-500 hover:underline">Create one →</Link>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-400 uppercase border-b border-gray-100">
                <th className="px-5 py-3 text-left font-medium">Name</th>
                <th className="px-5 py-3 text-left font-medium">Niche</th>
                <th className="px-5 py-3 text-left font-medium">Location</th>
                <th className="px-5 py-3 text-left font-medium">Status</th>
                <th className="px-5 py-3 text-left font-medium">Leads</th>
                <th className="px-5 py-3 text-left font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {campaigns.slice(0, 10).map((c: Campaign) => (
                <tr key={c.id} className="border-b border-gray-50 hover:bg-gray-50">
                  <td className="px-5 py-3 font-medium text-gray-900">{c.name}</td>
                  <td className="px-5 py-3 text-gray-500">{c.niche}</td>
                  <td className="px-5 py-3 text-gray-500">{c.location}</td>
                  <td className="px-5 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${statusColors[c.status] ?? 'bg-gray-100 text-gray-600'}`}>
                      {c.status.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-gray-500">{c._count?.leads ?? 0}</td>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3">
                      <Link to={`/campaigns/${c.id}`} className="text-brand-500 hover:underline text-xs">View →</Link>
                      <button
                        onClick={() => handleDelete(c.id, c.name)}
                        disabled={deletingId === c.id}
                        className="text-red-400 hover:text-red-600 text-xs disabled:opacity-50"
                      >
                        {deletingId === c.id ? '...' : 'Delete'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
