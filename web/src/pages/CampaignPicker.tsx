import React from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { getCampaigns } from '../api/client'

interface Campaign {
  id: string
  name: string
  status: string
  _count: { leads: number }
}

export function CampaignPicker({ title, suffix }: { title: string; suffix: string }) {
  const { data: campaigns = [], isLoading } = useQuery({ queryKey: ['campaigns'], queryFn: getCampaigns })

  return (
    <div className="p-6 space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
        <p className="text-gray-500 text-sm mt-1">Choose a campaign.</p>
      </div>

      {isLoading ? (
        <div className="text-gray-400 text-sm">Loading...</div>
      ) : campaigns.length === 0 ? (
        <div className="text-sm text-gray-500">
          No campaigns yet. <Link to="/campaigns/new" className="text-brand-500 hover:underline">Create one</Link>
        </div>
      ) : (
        <div className="bg-white rounded-lg border border-gray-200 divide-y divide-gray-100">
          {campaigns.map((c: Campaign) => (
            <Link key={c.id} to={`/campaigns/${c.id}${suffix}`} className="flex justify-between px-5 py-3 hover:bg-gray-50">
              <span className="font-medium text-gray-900">{c.name}</span>
              <span className="text-xs text-gray-400">{c._count?.leads ?? 0} leads · {c.status.replace('_', ' ')}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
