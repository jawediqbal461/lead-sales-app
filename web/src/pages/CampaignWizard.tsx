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

export function CampaignWizard() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<'ai' | 'manual'>('ai')
  const [siteUrl, setSiteUrl] = useState('')
  const [blueprint, setBlueprint] = useState<Blueprint | null>(null)
  const [blueprintCampaignId, setBlueprintCampaignId] = useState('')
  const [generatingBlueprint, setGeneratingBlueprint] = useState(false)
  const [approvingBlueprint, setApprovingBlueprint] = useState(false)
  const [form, setForm] = useState({
    name: '',
    niche: '',
    location: '',
    offerPrompt: '',
    dailyLimit: 20,
  })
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
    setError('')
    setGeneratingBlueprint(true)
    try {
      const res = await createFromSite(siteUrl)
      setBlueprint(res.blueprint as Blueprint)
      setBlueprintCampaignId(res.campaign_id as string)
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
        aiBriefJson: blueprint,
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
      setError('All fields are required')
      return
    }
    setError('')
    mutation.mutate(form)
  }

  return (
    <div className="p-6 max-w-2xl">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">New Campaign</h1>
      <p className="text-gray-500 text-sm mb-6">Configure your outreach campaign. AI will discover and contact leads automatically.</p>

      {/* Mode toggle */}
      <div className="flex gap-2 mb-6">
        <button
          type="button"
          onClick={() => { setMode('ai'); setBlueprint(null); setError('') }}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${mode === 'ai' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
        >
          🤖 AI from URL
        </button>
        <button
          type="button"
          onClick={() => { setMode('manual'); setBlueprint(null); setError('') }}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${mode === 'manual' ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
        >
          ✍️ Manual
        </button>
      </div>

      {/* AI Mode */}
      {mode === 'ai' && !blueprint && (
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Your Website URL</label>
            <input
              type="url"
              value={siteUrl}
              onChange={(e) => setSiteUrl(e.target.value)}
              placeholder="https://yourcompany.com"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <p className="text-xs text-gray-400 mt-1">AI will crawl your site to understand your business and generate a campaign blueprint.</p>
          </div>
          {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}
          <button
            type="button"
            onClick={handleGenerateBlueprint}
            disabled={generatingBlueprint}
            className="bg-indigo-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 transition-colors"
          >
            {generatingBlueprint ? '🔍 Analyzing your site...' : 'Generate Blueprint →'}
          </button>
        </div>
      )}

      {/* Blueprint editor */}
      {mode === 'ai' && blueprint && (
        <div className="space-y-5">
          <div className="bg-indigo-50 border border-indigo-200 rounded-lg px-4 py-3 text-sm text-indigo-700">
            ✅ Blueprint generated from <span className="font-medium">{siteUrl}</span>. Review and edit below.
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Campaign Name</label>
            <input type="text" value={blueprint.campaign_name} onChange={(e) => setBlueprint((b) => b ? { ...b, campaign_name: e.target.value } : b)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Ideal Customer Profile</label>
            <textarea value={blueprint.icp} onChange={(e) => setBlueprint((b) => b ? { ...b, icp: e.target.value } : b)}
              rows={2} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Search Queries ({blueprint.search_queries.length})</label>
            {blueprint.search_queries.map((q, i) => (
              <div key={i} className="flex gap-2 mb-2">
                <input type="text" value={q} onChange={(e) => setBlueprint((b) => { if (!b) return b; const sq = [...b.search_queries]; sq[i] = e.target.value; return { ...b, search_queries: sq } })}
                  className="flex-1 border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              </div>
            ))}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Offer Summary</label>
            <textarea value={blueprint.offer_summary} onChange={(e) => setBlueprint((b) => b ? { ...b, offer_summary: e.target.value } : b)}
              rows={3} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Angle</label>
              <input type="text" value={blueprint.angle} onChange={(e) => setBlueprint((b) => b ? { ...b, angle: e.target.value } : b)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">CTA Type</label>
              <select value={blueprint.cta_type} onChange={(e) => setBlueprint((b) => b ? { ...b, cta_type: e.target.value } : b)}
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
                {['BOOK_CALL', 'FREE_TRIAL', 'DEMO', 'AUDIT'].map((v) => <option key={v}>{v}</option>)}
              </select>
            </div>
          </div>
          {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={handleApproveBlueprint} disabled={approvingBlueprint}
              className="bg-indigo-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 transition-colors">
              {approvingBlueprint ? 'Launching...' : 'Launch with this Blueprint →'}
            </button>
            <button type="button" onClick={() => setBlueprint(null)}
              className="border border-gray-300 text-gray-600 px-4 py-2 rounded-lg text-sm hover:bg-gray-50">
              Back
            </button>
          </div>
        </div>
      )}

      {/* Manual Mode */}
      {mode === 'manual' && <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Campaign Name</label>
          <input
            type="text"
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="e.g. NYC Restaurant Outreach Q1"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Niche / Business Type</label>
            <input
              type="text"
              value={form.niche}
              onChange={(e) => setForm((f) => ({ ...f, niche: e.target.value }))}
              placeholder="e.g. restaurants, plumbers, dentists"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Target Location</label>
            <input
              type="text"
              value={form.location}
              onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
              placeholder="e.g. New York, NY"
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Your Offer (AI Prompt)</label>
          <textarea
            value={form.offerPrompt}
            onChange={(e) => setForm((f) => ({ ...f, offerPrompt: e.target.value }))}
            rows={4}
            placeholder="Describe your service and unique value proposition. e.g. 'We help restaurants get more reservations through targeted Google and Instagram ads. Free 30-day trial, no setup fee.'"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
          />
          <p className="text-xs text-gray-400 mt-1">This is used by AI to write personalized cold email sequences for each lead.</p>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Daily Email Limit</label>
          <input
            type="number"
            value={form.dailyLimit}
            onChange={(e) => setForm((f) => ({ ...f, dailyLimit: parseInt(e.target.value) || 20 }))}
            min={1}
            max={100}
            className="w-32 border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
          <p className="text-xs text-gray-400 mt-1">Emails sent per day across all inboxes. Recommended: 20-50 for new domains.</p>
        </div>

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>
        )}

        <div className="flex gap-3 pt-2">
          <button
            type="submit"
            disabled={mutation.isPending}
            className="bg-brand-500 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-brand-600 disabled:opacity-50 transition-colors"
          >
            {mutation.isPending ? 'Creating...' : 'Create Campaign & Start Discovery'}
          </button>
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="border border-gray-300 text-gray-600 px-4 py-2 rounded-lg text-sm hover:bg-gray-50"
          >
            Cancel
          </button>
        </div>
      </form>}
    </div>
  )
}
