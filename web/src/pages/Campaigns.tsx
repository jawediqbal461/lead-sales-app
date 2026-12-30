import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getCampaigns, createEmptyCampaign, updateCampaign, api } from '../api/client'
import { CampaignType, typeKey, useCampaignTypes, withProduct } from '../lib/campaignTypes'

interface Campaign {
  id: string
  name: string
  niche: string
  offerPrompt: string
  campaignType: string | null
  _count: { leads: number }
}

const input = 'w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm bg-white'

const errorText = (err: unknown) => (err as { response?: { data?: { message?: string } } }).response?.data?.message ?? 'Could not save. The offer needs at least 10 characters.'

function TypeSelect({ types, value, onChange }: { types: CampaignType[]; value: string; onChange: (v: string) => void }) {
  return (
    <select className={input} aria-label="Campaign type" value={value} onChange={(e) => onChange(e.target.value)}>
      {types.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
    </select>
  )
}

function Card({ campaign, types }: { campaign: Campaign; types: CampaignType[] }) {
  const queryClient = useQueryClient()
  const [type, setType] = useState(typeKey(campaign))
  const [offer, setOffer] = useState(campaign.offerPrompt)
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['campaigns'] })
  const save = useMutation({ mutationFn: () => updateCampaign(campaign.id, { campaignType: type, offerPrompt: offer }), onSuccess: refresh })
  const remove = useMutation({ mutationFn: () => api.delete(`/campaigns/${campaign.id}`), onSuccess: refresh })
  const suggested = types.find((t) => t.key === type)?.defaultOffer
  const changed = type !== typeKey(campaign) || offer !== campaign.offerPrompt

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-4 space-y-3">
      <div className="flex flex-wrap justify-between gap-2">
        <div>
          <div className="font-semibold text-gray-900">{campaign.name}</div>
          <div className="text-xs text-gray-400">{campaign.niche}</div>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <Link to={`/campaigns/${campaign.id}`} className="text-brand-500 hover:underline">{campaign._count.leads} leads</Link>
          <button className="text-red-500 hover:underline" onClick={() => confirm(`Delete "${campaign.name}" and all its leads?`) && remove.mutate()}>Delete</button>
        </div>
      </div>
      <div className="max-w-xs"><TypeSelect types={types} value={type} onChange={setType} /></div>
      <label className="block text-xs font-medium text-gray-500 uppercase">
        Offer used in emails and DMs
        <textarea className={`${input} mt-1 normal-case`} rows={4} value={offer} onChange={(e) => setOffer(e.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button className="bg-green-600 text-white px-4 py-1.5 rounded-lg text-sm font-medium disabled:opacity-40" disabled={!changed || save.isPending} onClick={() => save.mutate()}>Save</button>
        {suggested && <button className="text-sm text-brand-500 hover:underline" onClick={() => setOffer(withProduct(suggested, campaign.name.split(' — ')[0]))}>Use suggested offer</button>}
        {save.isSuccess && !changed && <span className="text-sm text-gray-500">Saved. New emails use this offer; ones already written do not change.</span>}
        {save.isError && <span className="text-sm text-red-600">{errorText(save.error)}</span>}
      </div>
    </div>
  )
}

export function Campaigns() {
  const queryClient = useQueryClient()
  const types = useCampaignTypes()
  const { data: campaigns = [] } = useQuery<Campaign[]>({ queryKey: ['campaigns'], queryFn: getCampaigns })
  const [name, setName] = useState('')
  const [type, setType] = useState('influencer')
  const [offer, setOffer] = useState('')
  const create = useMutation({
    mutationFn: () => createEmptyCampaign({ name, campaignType: type, offerPrompt: offer }),
    onSuccess: () => { setName(''); setOffer(''); queryClient.invalidateQueries({ queryKey: ['campaigns'] }) },
  })
  const suggested = types.find((t) => t.key === type)?.defaultOffer

  return (
    <div className="p-6 space-y-4 max-w-3xl">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Campaigns &amp; Offers</h1>
          <p className="text-sm text-gray-500 mt-1">Each campaign has one kind of lead and its own offer.</p>
        </div>
        <Link to="/campaigns/new" className="self-start bg-brand-500 text-white px-4 py-2 rounded-lg text-sm font-medium">Find leads with AI</Link>
      </div>

      <form className="bg-white rounded-lg border border-gray-200 p-4 space-y-2" onSubmit={(e) => { e.preventDefault(); create.mutate() }}>
        <div className="text-sm font-semibold text-gray-800">New list for your own leads (nothing is searched)</div>
        <div className="grid grid-cols-2 gap-2">
          <input className={input} placeholder="List name" aria-label="List name" value={name} onChange={(e) => setName(e.target.value)} />
          <TypeSelect types={types} value={type} onChange={setType} />
        </div>
        <textarea className={input} rows={3} aria-label="Offer" placeholder="What are you offering these people?" value={offer} onChange={(e) => setOffer(e.target.value)} />
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="bg-green-600 text-white px-4 py-1.5 rounded-lg text-sm font-medium disabled:opacity-40" disabled={!name.trim() || offer.trim().length < 10 || create.isPending}>Create list</button>
          {suggested && <button type="button" className="text-sm text-brand-500 hover:underline" onClick={() => setOffer(suggested)}>Use suggested offer</button>}
          {create.isSuccess && <span className="text-sm text-gray-500">Created. Now add leads from the Leads page.</span>}
          {create.isError && <span className="text-sm text-red-600">{errorText(create.error)}</span>}
        </div>
      </form>

      {types.length > 0 && campaigns.map((c) => <Card key={c.id} campaign={c} types={types} />)}
    </div>
  )
}
