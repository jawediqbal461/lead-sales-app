import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createCampaign, createFromSite, approveBlueprint } from '../api/client'

interface Blueprint {
  campaign_name: string
  icp: string
  search_queries: string[]
  offer_summary: string
  angle: string
  cta_type: string
}

const CAMPAIGN_TYPES = [
  {
    id: 'direct_outreach',
    icon: '🎯',
    label: 'Direct Client Outreach',
    desc: 'Find business owners directly — email, phone, social profiles. Best for B2B services.',
    targets: 'Business owners, decision makers, local businesses',
  },
  {
    id: 'influencer',
    icon: '🎥',
    label: 'YouTubers & Influencers',
    desc: 'Target content creators, YouTubers, Instagrammers for sponsorships or collaborations.',
    targets: 'YouTubers, Instagram creators, TikTokers, podcasters',
  },
  {
    id: 'affiliate',
    icon: '🤝',
    label: 'Affiliates & Marketers',
    desc: 'Find affiliates and digital marketers to promote your offer on commission.',
    targets: 'Affiliate marketers, media buyers, marketing agencies',
  },
  {
    id: 'ecommerce',
    icon: '🛒',
    label: 'E-commerce & Store Owners',
    desc: 'Target Shopify/WooCommerce store owners for tools, services, or integrations.',
    targets: 'Online store owners, dropshippers, e-commerce brands',
  },
]

export function CampaignWizard() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [step, setStep] = useState<'url' | 'type' | 'blueprint' | 'manual'>('url')
  const [siteUrl, setSiteUrl] = useState('')
  const [campaignType, setCampaignType] = useState('')
  const [blueprint, setBlueprint] = useState<Blueprint | null>(null)
  const [blueprintCampaignId, setBlueprintCampaignId] = useState('')
  const [generatingBlueprint, setGeneratingBlueprint] = useState(false)
  const [approvingBlueprint, setApprovingBlueprint] = useState(false)
  const [form, setForm] = useState({ name: '', niche: '', location: '', offerPrompt: '', dailyLimit: 20 })
  const [error, setError] = useState('')

  const mutation = useMutation({
    mutationFn: createCampaign,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['campaigns'] })
      navigate(`/campaigns/${data.id}`)
    },
    onError: (err: Error) => setError(err.message),
  })

  const handleGenerateBlueprint = async () => {
    if (!siteUrl) { setError('Enter a website URL first'); return }
    if (!campaignType) { setError('Select a campaign type first'); return }
    setError('')
    setGeneratingBlueprint(true)
    try {
      const res = await createFromSite(siteUrl, campaignType)
      setBlueprint(res.blueprint as Blueprint)
      setBlueprintCampaignId(res.campaign_id as string)
      setStep('blueprint')
    } catch {
      setError('Could not analyze the site. Check the URL and try again.')
    } finally {
      setGeneratingBlueprint(false)
    }
  }

  const handleApproveBlueprint = async () => {
    if (!blueprint) return
    setError('')
    setApprovingBlueprint(true)
    try {
      await approveBlueprint(blueprintCampaignId, {
        name: blueprint.campaign_name,
        niche: blueprint.icp,
        offerPrompt: blueprint.offer_summary,
        aiBriefJson: { ...blueprint, campaign_type: campaignType },
      })
      queryClient.invalidateQueries({ queryKey: ['campaigns'] })
      navigate(`/campaigns/${blueprintCampaignId}`)
    } catch {
      setError('Failed to approve blueprint. Try again.')
    } finally {
      setApprovingBlueprint(false)
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name || !form.niche || !form.location || !form.offerPrompt) {
      setError('All fields are required'); return
    }
    setError('')
    mutation.mutate(form)
  }

  // Step 1: URL input
  if (step === 'url') {
    return (
      <div className="p-6 max-w-2xl">
        <h1 className="text-2xl font-bold text-gray-900 mb-1">New Campaign</h1>
        <p className="text-gray-500 text-sm mb-6">Enter your website — AI will analyze it and build a targeted campaign.</p>

        <div className="bg-gradient-to-br from-indigo-50 to-purple-50 border border-indigo-200 rounded-xl p-5 mb-6">
          <div className="flex items-center gap-2 mb-3">
            <span className="text-lg">🤖</span>
            <span className="font-semibold text-gray-900">AI Site Analysis</span>
            <span className="text-xs bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full">Recommended</span>
          </div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Your Website or Client Site URL</label>
          <input
            type="url"
            value={siteUrl}
            onChange={(e) => setSiteUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && siteUrl && setStep('type')}
            placeholder="https://yourcompany.com"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white mb-3"
          />
          {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg mb-3">{error}</div>}
          <button
            type="button"
            onClick={() => { if (!siteUrl) { setError('Enter a URL first'); return } setError(''); setStep('type') }}
            className="bg-indigo-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-indigo-700 transition-colors"
          >
            Next: Choose Campaign Type →
          </button>
        </div>

        <div className="flex items-center gap-3 mb-4">
          <div className="flex-1 border-t border-gray-200" />
          <button type="button" onClick={() => setStep('manual')} className="text-xs text-gray-400 hover:text-gray-600">or set up manually</button>
          <div className="flex-1 border-t border-gray-200" />
        </div>
      </div>
    )
  }

  // Step 2: Campaign type selection
  if (step === 'type') {
    return (
      <div className="p-6 max-w-2xl">
        <button onClick={() => setStep('url')} className="text-sm text-gray-500 hover:text-gray-700 mb-4 flex items-center gap-1">← Back</button>
        <h1 className="text-2xl font-bold text-gray-900 mb-1">Who do you want to target?</h1>
        <p className="text-gray-500 text-sm mb-6">AI will generate different search queries and angles based on your campaign type.</p>

        <div className="grid grid-cols-1 gap-3 mb-6">
          {CAMPAIGN_TYPES.map((ct) => (
            <button
              key={ct.id}
              type="button"
              onClick={() => setCampaignType(ct.id)}
              className={`text-left border-2 rounded-xl p-4 transition-all ${campaignType === ct.id ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200 hover:border-gray-300 bg-white'}`}
            >
              <div className="flex items-start gap-3">
                <span className="text-2xl">{ct.icon}</span>
                <div>
                  <div className="font-semibold text-gray-900 text-sm">{ct.label}</div>
                  <div className="text-xs text-gray-500 mt-0.5">{ct.desc}</div>
                  <div className="text-xs text-indigo-600 mt-1">Targets: {ct.targets}</div>
                </div>
                {campaignType === ct.id && <span className="ml-auto text-indigo-600 text-lg">✓</span>}
              </div>
            </button>
          ))}
        </div>

        {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg mb-4">{error}</div>}

        <button
          type="button"
          onClick={handleGenerateBlueprint}
          disabled={!campaignType || generatingBlueprint}
          className="w-full bg-indigo-600 text-white py-3 rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 transition-colors"
        >
          {generatingBlueprint ? '🔍 Analyzing site & generating blueprint...' : '✨ Analyze Site & Generate Blueprint →'}
        </button>
        <p className="text-xs text-gray-400 text-center mt-2">Analyzing: <span className="font-medium">{siteUrl}</span></p>
      </div>
    )
  }

  // Step 3: Blueprint review
  if (step === 'blueprint' && blueprint) {
    const selectedType = CAMPAIGN_TYPES.find(c => c.id === campaignType)
    return (
      <div className="p-6 max-w-2xl">
        <button onClick={() => { setStep('type'); setBlueprint(null) }} className="text-sm text-gray-500 hover:text-gray-700 mb-4 flex items-center gap-1">← Back</button>
        <h1 className="text-2xl font-bold text-gray-900 mb-1">AI Campaign Blueprint</h1>
        <div className="flex gap-2 mb-4">
          <span className="text-xs bg-indigo-100 text-indigo-700 px-2 py-1 rounded-full">{selectedType?.icon} {selectedType?.label}</span>
          <span className="text-xs bg-gray-100 text-gray-600 px-2 py-1 rounded-full">📡 {siteUrl}</span>
        </div>
        <div className="bg-green-50 border border-green-200 rounded-lg px-4 py-3 text-sm text-green-700 mb-5">
          ✅ Blueprint generated — review and edit before launching.
        </div>

        <div className="space-y-5">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Campaign Name</label>
            <input type="text" value={blueprint.campaign_name}
              onChange={(e) => setBlueprint((b) => b ? { ...b, campaign_name: e.target.value } : b)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Target Profile (ICP)</label>
            <textarea value={blueprint.icp}
              onChange={(e) => setBlueprint((b) => b ? { ...b, icp: e.target.value } : b)}
              rows={2} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Search Queries ({blueprint.search_queries.length}) — used to find leads</label>
            {blueprint.search_queries.map((q, i) => (
              <div key={i} className="flex gap-2 mb-2">
                <span className="text-xs text-gray-400 w-5 mt-2">{i + 1}.</span>
                <input type="text" value={q}
                  onChange={(e) => setBlueprint((b) => { if (!b) return b; const sq = [...b.search_queries]; sq[i] = e.target.value; return { ...b, search_queries: sq } })}
                  className="flex-1 border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </div>
            ))}
            <button type="button"
              onClick={() => setBlueprint((b) => b ? { ...b, search_queries: [...b.search_queries, ''] } : b)}
              className="text-xs text-indigo-600 hover:text-indigo-800 mt-1">+ Add query</button>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Offer / Value Proposition</label>
            <textarea value={blueprint.offer_summary}
              onChange={(e) => setBlueprint((b) => b ? { ...b, offer_summary: e.target.value } : b)}
              rows={3} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Outreach Angle</label>
              <input type="text" value={blueprint.angle}
                onChange={(e) => setBlueprint((b) => b ? { ...b, angle: e.target.value } : b)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">CTA Type</label>
              <select value={blueprint.cta_type}
                onChange={(e) => setBlueprint((b) => b ? { ...b, cta_type: e.target.value } : b)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                {['BOOK_CALL', 'FREE_TRIAL', 'DEMO', 'AUDIT', 'AFFILIATE_JOIN', 'COLLAB'].map((v) => <option key={v}>{v}</option>)}
              </select>
            </div>
          </div>

          {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={handleApproveBlueprint} disabled={approvingBlueprint}
              className="bg-indigo-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 transition-colors">
              {approvingBlueprint ? 'Launching...' : '🚀 Launch Campaign →'}
            </button>
            <button type="button" onClick={() => { setStep('type'); setBlueprint(null) }}
              className="border border-gray-300 text-gray-600 px-4 py-2 rounded-lg text-sm hover:bg-gray-50">
              Back
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Manual mode
  return (
    <div className="p-6 max-w-2xl">
      <button onClick={() => setStep('url')} className="text-sm text-gray-500 hover:text-gray-700 mb-4 flex items-center gap-1">← Use AI instead</button>
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Manual Campaign Setup</h1>
      <p className="text-gray-500 text-sm mb-6">Configure campaign details manually.</p>
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Campaign Name</label>
          <input type="text" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="e.g. NYC Restaurant Outreach Q1"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Niche / Business Type</label>
            <input type="text" value={form.niche} onChange={(e) => setForm((f) => ({ ...f, niche: e.target.value }))}
              placeholder="e.g. restaurants, plumbers"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Target Location</label>
            <input type="text" value={form.location} onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
              placeholder="e.g. New York, NY"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Your Offer (AI Prompt)</label>
          <textarea value={form.offerPrompt} onChange={(e) => setForm((f) => ({ ...f, offerPrompt: e.target.value }))}
            rows={4} placeholder="Describe your service and unique value proposition."
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none" />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Daily Email Limit</label>
          <input type="number" value={form.dailyLimit} onChange={(e) => setForm((f) => ({ ...f, dailyLimit: parseInt(e.target.value) || 20 }))}
            min={1} max={100}
            className="w-32 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          <p className="text-xs text-gray-400 mt-1">Recommended: 20-50 for new domains.</p>
        </div>
        {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}
        <div className="flex gap-3 pt-2">
          <button type="submit" disabled={mutation.isPending}
            className="bg-indigo-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 transition-colors">
            {mutation.isPending ? 'Creating...' : 'Create Campaign & Start Discovery'}
          </button>
          <button type="button" onClick={() => navigate(-1)}
            className="border border-gray-300 text-gray-600 px-4 py-2 rounded-lg text-sm hover:bg-gray-50">Cancel</button>
        </div>
      </form>
    </div>
  )
}
