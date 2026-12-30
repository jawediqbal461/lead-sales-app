import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createCampaign, analyzeSite, suggestAudiences, createFromSite, approveBlueprint } from '../api/client'

const apiError = (err: unknown, fallback: string): string => {
  const data = (err as { response?: { data?: { message?: string; error?: string } } }).response?.data
  return data?.message ?? data?.error ?? fallback
}

// ── Types ────────────────────────────────────────────────────────────────────
interface SiteAnalysis {
  business_name: string
  industry: string
  what_they_sell: string
  target_market: string
  unique_value: string
  offer_one_liner: string
}

interface AudienceSegment {
  id: string
  name: string
  description: string
  platform: string
  search_queries: string[]
  cta_type: string
}

interface Blueprint {
  campaign_name: string
  icp: string
  search_queries: string[]
  offer_summary: string
  angle: string
  cta_type: string
}

// ── Constants ─────────────────────────────────────────────────────────────────
const CAMPAIGN_TYPES = [
  { id: 'direct_outreach', icon: '🎯', label: 'Direct Client Outreach', desc: 'Business owners, local businesses, decision makers' },
  { id: 'influencer',      icon: '🎥', label: 'YouTubers & Influencers',  desc: 'Content creators, sponsorships, collaborations' },
  { id: 'affiliate',       icon: '🤝', label: 'Affiliates & Marketers',   desc: 'Commission-based partners, media buyers, agencies' },
  { id: 'ecommerce',       icon: '🛒', label: 'E-commerce Store Owners',  desc: 'Shopify, WooCommerce, Amazon, dropshippers' },
]

const TONES = ['Professional', 'Conversational', 'Friendly', 'Direct', 'Formal']

// ── Helpers ───────────────────────────────────────────────────────────────────
function Step({ n, label, active, done }: { n: number; label: string; active: boolean; done: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <div className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold
        ${done ? 'bg-green-500 text-white' : active ? 'bg-indigo-600 text-white' : 'bg-gray-200 text-gray-500'}`}>
        {done ? '✓' : n}
      </div>
      <span className={`text-xs ${active ? 'text-gray-900 font-medium' : 'text-gray-400'}`}>{label}</span>
    </div>
  )
}

function Stepper({ current }: { current: number }) {
  const steps = ['URL', 'Analyze', 'Type', 'Audience', 'Options', 'Launch']
  return (
    <div className="flex items-center gap-1 mb-8 flex-wrap">
      {steps.map((s, i) => (
        <React.Fragment key={s}>
          <Step n={i + 1} label={s} active={current === i + 1} done={current > i + 1} />
          {i < steps.length - 1 && <div className="w-4 h-px bg-gray-300 mx-1" />}
        </React.Fragment>
      ))}
    </div>
  )
}

// ── Main Component ────────────────────────────────────────────────────────────
export function CampaignWizard() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [step, setStep] = useState(1)
  const [siteUrl, setSiteUrl] = useState('')
  const [siteText, setSiteText] = useState('')
  const [analysis, setAnalysis] = useState<SiteAnalysis | null>(null)
  const [campaignType, setCampaignType] = useState('')
  const [segments, setSegments] = useState<AudienceSegment[]>([])
  const [selectedSegmentIds, setSelectedSegmentIds] = useState<Set<string>>(new Set())
  const [location, setLocation] = useState('')
  const [tone, setTone] = useState('Conversational')
  const [followUpDays, setFollowUpDays] = useState([3, 7])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [blueprintId, setBlueprintId] = useState('')
  const [blueprint, setBlueprint] = useState<Blueprint | null>(null)
  const [approving, setApproving] = useState(false)

  // Manual form
  const [showManual, setShowManual] = useState(false)
  const [form, setForm] = useState({ name: '', niche: '', location: '', offerPrompt: '', dailyLimit: 20 })

  const mutation = useMutation({
    mutationFn: createCampaign,
    onSuccess: (data) => { queryClient.invalidateQueries({ queryKey: ['campaigns'] }); navigate(`/campaigns/${data.id}`) },
    onError: (err: Error) => setError(err.message),
  })

  // ── Step handlers ────────────────────────────────────────────────────────
  const handleAnalyze = async () => {
    if (!siteUrl) { setError('Enter a URL first'); return }
    setError(''); setLoading(true)
    try {
      const res = await analyzeSite(siteUrl)
      setAnalysis(res.analysis as SiteAnalysis)
      setSiteText(res.siteText as string)
      setStep(2)
    } catch (err) { setError(apiError(err, 'Could not fetch site. Check the URL and try again.')) }
    finally { setLoading(false) }
  }

  const handleTypeSelect = async (type: string) => {
    setCampaignType(type)
    setError(''); setLoading(true)
    setStep(3)
    try {
      const res = await suggestAudiences(analysis, type)
      setSegments(res.segments as AudienceSegment[])
      setSelectedSegmentIds(new Set((res.segments as AudienceSegment[]).map((s) => s.id)))
      setStep(4)
    } catch (err) { setError(apiError(err, 'Could not generate audience suggestions. Try again.')); setStep(3) }
    finally { setLoading(false) }
  }

  const handleLaunch = async () => {
    const selected = segments.filter((s) => selectedSegmentIds.has(s.id))
    if (selected.length === 0) { setError('Select at least one audience segment'); return }
    setError(''); setLoading(true)
    try {
      const res = await createFromSite({ url: siteUrl, campaignType, selectedSegments: selected, siteText, analysis, location, tone })
      setBlueprint(res.blueprint as Blueprint)
      setBlueprintId(res.campaign_id as string)
      setStep(6)
    } catch (err) { setError(apiError(err, 'Failed to generate campaign. Try again.')) }
    finally { setLoading(false) }
  }

  const handleApprove = async () => {
    if (!blueprint) return
    setError(''); setApproving(true)
    try {
      await approveBlueprint(blueprintId, {
        name: blueprint.campaign_name, niche: blueprint.icp,
        offerPrompt: blueprint.offer_summary,
        aiBriefJson: { ...blueprint, campaign_type: campaignType, location, tone, followUpDays },
      })
      queryClient.invalidateQueries({ queryKey: ['campaigns'] })
      navigate(`/campaigns/${blueprintId}`)
    } catch { setError('Failed to launch. Try again.') }
    finally { setApproving(false) }
  }

  const toggleSegment = (id: string) => {
    setSelectedSegmentIds((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  // ── Render ───────────────────────────────────────────────────────────────

  // Step 1: URL
  if (step === 1) return (
    <div className="p-6 max-w-2xl">
      <Stepper current={1} />
      <h1 className="text-2xl font-bold text-gray-900 mb-1">New Campaign</h1>
      <p className="text-sm text-gray-500 mb-6">Enter your website — AI will analyze it and build a targeted campaign automatically.</p>

      <div className="bg-gradient-to-br from-indigo-50 to-purple-50 border border-indigo-200 rounded-xl p-5 mb-5">
        <div className="flex items-center gap-2 mb-3">
          <span className="text-lg">🌐</span>
          <span className="font-semibold text-gray-900">Your Website URL</span>
          <span className="text-xs bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full">AI analyzes automatically</span>
        </div>
        <input
          type="url" value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && handleAnalyze()}
          placeholder="https://yourcompany.com"
          className="w-full border border-gray-300 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white mb-3"
        />
        {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg mb-3">{error}</div>}
        <button onClick={handleAnalyze} disabled={loading || !siteUrl}
          className="w-full bg-indigo-600 text-white py-2.5 rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50 transition-colors">
          {loading ? '🔍 Analyzing site...' : '✨ Analyze & Start →'}
        </button>
      </div>

      <div className="flex items-center gap-3">
        <div className="flex-1 border-t border-gray-200" />
        <button onClick={() => setShowManual(!showManual)} className="text-xs text-gray-400 hover:text-gray-600">
          {showManual ? '▲ hide' : '▼ set up manually instead'}
        </button>
        <div className="flex-1 border-t border-gray-200" />
      </div>

      {showManual && (
        <form onSubmit={(e) => { e.preventDefault(); if (!form.name || !form.niche || !form.location || !form.offerPrompt) { setError('All fields required'); return } setError(''); mutation.mutate(form) }} className="mt-5 space-y-4">
          <div><label className="block text-xs font-medium text-gray-700 mb-1">Campaign Name</label>
            <input type="text" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="NYC Restaurant Outreach Q1" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-xs font-medium text-gray-700 mb-1">Niche</label>
              <input type="text" value={form.niche} onChange={(e) => setForm((f) => ({ ...f, niche: e.target.value }))} placeholder="restaurants, dentists" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" /></div>
            <div><label className="block text-xs font-medium text-gray-700 mb-1">Location</label>
              <input type="text" value={form.location} onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))} placeholder="New York, NY" className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" /></div>
          </div>
          <div><label className="block text-xs font-medium text-gray-700 mb-1">Your Offer</label>
            <textarea value={form.offerPrompt} onChange={(e) => setForm((f) => ({ ...f, offerPrompt: e.target.value }))} rows={3} placeholder="Describe your service..." className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none" /></div>
          {error && <div className="text-red-600 text-sm">{error}</div>}
          <button type="submit" disabled={mutation.isPending} className="bg-indigo-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">{mutation.isPending ? 'Creating...' : 'Create Campaign'}</button>
        </form>
      )}
    </div>
  )

  // Step 2: Analysis result
  if (step === 2 && analysis) return (
    <div className="p-6 max-w-2xl">
      <Stepper current={2} />
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Site Analysis</h1>
      <p className="text-sm text-gray-500 mb-5">AI analyzed your site. Review and continue.</p>

      <div className="bg-white border border-gray-200 rounded-xl p-5 mb-5 space-y-3">
        <div className="flex items-center gap-3 pb-3 border-b border-gray-100">
          <div className="w-10 h-10 bg-indigo-100 rounded-lg flex items-center justify-center text-xl">🏢</div>
          <div>
            <div className="font-semibold text-gray-900">{analysis.business_name}</div>
            <div className="text-xs text-indigo-600">{analysis.industry}</div>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 text-sm">
          <div><span className="text-gray-500">Sells:</span> <span className="text-gray-800">{analysis.what_they_sell}</span></div>
          <div><span className="text-gray-500">Target:</span> <span className="text-gray-800">{analysis.target_market}</span></div>
          <div><span className="text-gray-500">Value:</span> <span className="text-gray-800">{analysis.unique_value}</span></div>
          <div className="bg-green-50 border border-green-200 rounded-lg px-3 py-2">
            <span className="text-xs text-green-600 font-medium">Email One-liner:</span>
            <div className="text-green-800 text-sm mt-0.5">"{analysis.offer_one_liner}"</div>
          </div>
        </div>
      </div>

      <button onClick={() => setStep(3)} className="w-full bg-indigo-600 text-white py-2.5 rounded-lg text-sm font-medium hover:bg-indigo-700">
        Looks good — Choose Campaign Type →
      </button>
    </div>
  )

  // Step 3: Campaign type
  if (step === 3) return (
    <div className="p-6 max-w-2xl">
      <Stepper current={3} />
      <button onClick={() => setStep(2)} className="text-sm text-gray-500 hover:text-gray-700 mb-4 flex items-center gap-1">← Back</button>
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Who do you want to target?</h1>
      <p className="text-sm text-gray-500 mb-5">AI will generate different audience segments based on your choice.</p>

      {loading && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-6 text-center mb-4">
          <div className="text-2xl mb-2">🤖</div>
          <div className="text-sm text-indigo-700 font-medium">Generating audience suggestions...</div>
          <div className="text-xs text-indigo-500 mt-1">AI is researching the best segments for {analysis?.business_name}</div>
        </div>
      )}

      {!loading && (
        <div className="grid grid-cols-1 gap-3">
          {CAMPAIGN_TYPES.map((ct) => (
            <button key={ct.id} onClick={() => handleTypeSelect(ct.id)}
              className="text-left border-2 border-gray-200 hover:border-indigo-400 bg-white rounded-xl p-4 transition-all hover:shadow-sm">
              <div className="flex items-center gap-3">
                <span className="text-2xl">{ct.icon}</span>
                <div>
                  <div className="font-semibold text-gray-900 text-sm">{ct.label}</div>
                  <div className="text-xs text-gray-500 mt-0.5">{ct.desc}</div>
                </div>
                <span className="ml-auto text-gray-300 text-lg">→</span>
              </div>
            </button>
          ))}
        </div>
      )}
      {error && <div className="mt-3 bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}
    </div>
  )

  // Step 4: Audience segments
  if (step === 4) return (
    <div className="p-6 max-w-2xl">
      <Stepper current={4} />
      <button onClick={() => setStep(3)} className="text-sm text-gray-500 hover:text-gray-700 mb-4 flex items-center gap-1">← Back</button>
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Select Target Audiences</h1>
      <p className="text-sm text-gray-500 mb-5">AI suggested these segments. Tick the ones you want to target.</p>

      <div className="space-y-3 mb-5">
        {segments.map((seg) => {
          const checked = selectedSegmentIds.has(seg.id)
          return (
            <button key={seg.id} onClick={() => toggleSegment(seg.id)}
              className={`w-full text-left border-2 rounded-xl p-4 transition-all ${checked ? 'border-indigo-500 bg-indigo-50' : 'border-gray-200 bg-white hover:border-gray-300'}`}>
              <div className="flex items-start gap-3">
                <div className={`w-5 h-5 rounded border-2 mt-0.5 flex items-center justify-center flex-shrink-0 ${checked ? 'border-indigo-500 bg-indigo-500' : 'border-gray-300'}`}>
                  {checked && <span className="text-white text-xs">✓</span>}
                </div>
                <div className="flex-1">
                  <div className="font-semibold text-gray-900 text-sm">{seg.name}</div>
                  <div className="text-xs text-gray-500 mt-0.5">{seg.description}</div>
                  <div className="flex items-center gap-2 mt-2">
                    <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full">📡 {seg.platform}</span>
                    <span className="text-xs bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full">{seg.cta_type}</span>
                    <span className="text-xs text-gray-400">{seg.search_queries.length} queries</span>
                  </div>
                </div>
              </div>
            </button>
          )
        })}
      </div>

      <div className="text-xs text-gray-500 mb-4">{selectedSegmentIds.size} of {segments.length} segments selected</div>
      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg mb-4">{error}</div>}
      <button onClick={() => setStep(5)} disabled={selectedSegmentIds.size === 0}
        className="w-full bg-indigo-600 text-white py-2.5 rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">
        Next: Campaign Options →
      </button>
    </div>
  )

  // Step 5: Options
  if (step === 5) return (
    <div className="p-6 max-w-2xl">
      <Stepper current={5} />
      <button onClick={() => setStep(4)} className="text-sm text-gray-500 hover:text-gray-700 mb-4 flex items-center gap-1">← Back</button>
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Campaign Options</h1>
      <p className="text-sm text-gray-500 mb-5">Fine-tune targeting and email style.</p>

      <div className="space-y-5">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">📍 Target Location <span className="text-gray-400 font-normal">(optional)</span></label>
          <input type="text" value={location} onChange={(e) => setLocation(e.target.value)}
            placeholder="e.g. New York, NY  or  Dubai  or  London"
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          <p className="text-xs text-gray-400 mt-1">Added to search queries for local targeting</p>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">✉️ Email Tone</label>
          <div className="flex flex-wrap gap-2">
            {TONES.map((t) => (
              <button key={t} onClick={() => setTone(t)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${tone === t ? 'bg-indigo-600 text-white border-indigo-600' : 'border-gray-300 text-gray-600 hover:border-indigo-400'}`}>
                {t}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">🔁 Follow-up Schedule</label>
          <div className="flex items-center gap-3 text-sm text-gray-600">
            <span>Email 1: Day 1</span>
            <span className="text-gray-400">→</span>
            <span>Follow-up 1: Day
              <input type="number" value={followUpDays[0]} onChange={(e) => setFollowUpDays([+e.target.value, followUpDays[1]])}
                className="w-12 mx-1 border border-gray-300 rounded px-1 py-0.5 text-center" min={1} max={14} />
            </span>
            <span className="text-gray-400">→</span>
            <span>Follow-up 2: Day
              <input type="number" value={followUpDays[1]} onChange={(e) => setFollowUpDays([followUpDays[0], +e.target.value])}
                className="w-12 mx-1 border border-gray-300 rounded px-1 py-0.5 text-center" min={1} max={30} />
            </span>
          </div>
        </div>

        <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 text-sm">
          <div className="font-medium text-gray-700 mb-2">📋 Summary</div>
          <div className="space-y-1 text-gray-600 text-xs">
            <div>🏢 Business: <strong>{analysis?.business_name}</strong></div>
            <div>🎯 Type: <strong>{CAMPAIGN_TYPES.find(c => c.id === campaignType)?.label}</strong></div>
            <div>👥 Segments: <strong>{selectedSegmentIds.size} selected</strong></div>
            {location && <div>📍 Location: <strong>{location}</strong></div>}
            <div>✉️ Tone: <strong>{tone}</strong></div>
          </div>
        </div>
      </div>

      {error && <div className="mt-4 bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}
      <button onClick={handleLaunch} disabled={loading}
        className="mt-5 w-full bg-indigo-600 text-white py-3 rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">
        {loading ? '🤖 Generating blueprint & starting lead discovery...' : '🚀 Generate Blueprint & Find Leads →'}
      </button>
    </div>
  )

  // Step 6: Blueprint review + approve
  if (step === 6 && blueprint) return (
    <div className="p-6 max-w-2xl">
      <Stepper current={6} />
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Review & Launch</h1>
      <div className="bg-green-50 border border-green-200 rounded-lg px-4 py-3 text-sm text-green-700 mb-5">
        ✅ Blueprint ready — review, edit if needed, then launch lead discovery.
      </div>

      <div className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Campaign Name</label>
          <input type="text" value={blueprint.campaign_name}
            onChange={(e) => setBlueprint((b) => b ? { ...b, campaign_name: e.target.value } : b)}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Target Profile</label>
          <textarea value={blueprint.icp} onChange={(e) => setBlueprint((b) => b ? { ...b, icp: e.target.value } : b)}
            rows={2} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none" />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Search Queries ({blueprint.search_queries.length}) — used to find leads</label>
          {blueprint.search_queries.map((q, i) => (
            <div key={i} className="flex gap-2 mb-1.5">
              <span className="text-xs text-gray-400 w-5 mt-2">{i + 1}.</span>
              <input type="text" value={q}
                onChange={(e) => setBlueprint((b) => { if (!b) return b; const sq = [...b.search_queries]; sq[i] = e.target.value; return { ...b, search_queries: sq } })}
                className="flex-1 border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
              <button onClick={() => setBlueprint((b) => b ? { ...b, search_queries: b.search_queries.filter((_, j) => j !== i) } : b)}
                className="text-gray-400 hover:text-red-500 text-sm px-1">✕</button>
            </div>
          ))}
          <button onClick={() => setBlueprint((b) => b ? { ...b, search_queries: [...b.search_queries, ''] } : b)}
            className="text-xs text-indigo-600 hover:text-indigo-800 mt-1">+ Add query</button>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-700 mb-1">Offer / Value Proposition</label>
          <textarea value={blueprint.offer_summary} onChange={(e) => setBlueprint((b) => b ? { ...b, offer_summary: e.target.value } : b)}
            rows={3} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none" />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">Outreach Angle</label>
            <input type="text" value={blueprint.angle} onChange={(e) => setBlueprint((b) => b ? { ...b, angle: e.target.value } : b)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">CTA Type</label>
            <select value={blueprint.cta_type} onChange={(e) => setBlueprint((b) => b ? { ...b, cta_type: e.target.value } : b)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500">
              {['BOOK_CALL', 'FREE_TRIAL', 'DEMO', 'AUDIT', 'AFFILIATE_JOIN', 'COLLAB'].map((v) => <option key={v}>{v}</option>)}
            </select>
          </div>
        </div>
      </div>

      {error && <div className="mt-4 bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">{error}</div>}
      <div className="flex gap-3 mt-5">
        <button onClick={handleApprove} disabled={approving}
          className="flex-1 bg-indigo-600 text-white py-3 rounded-lg text-sm font-medium hover:bg-indigo-700 disabled:opacity-50">
          {approving ? 'Launching...' : '🚀 Launch Campaign & Find Leads →'}
        </button>
        <button onClick={() => setStep(5)} className="border border-gray-300 text-gray-600 px-4 py-2 rounded-lg text-sm hover:bg-gray-50">Back</button>
      </div>
    </div>
  )

  return <div className="p-6"><div className="text-gray-500">Loading...</div></div>
}
