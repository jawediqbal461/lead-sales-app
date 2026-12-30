import React, { useState } from 'react'
import { useParams, Link, NavLink } from 'react-router-dom'
import { STEPS, StepKey } from '../lib/steps'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getAllLeads, getCampaigns, bulkLeads, updateLead, findSocials, scoreLeads } from '../api/client'
import { EmailStatusBadge, FunnelStageBadge } from '../components/ui/Badge'
import { SocialCell, needsDm } from '../components/SocialCell'
import { downloadCsv } from '../lib/csv'
import { AddLeads } from '../components/AddLeads'
import { typeKey, useCampaignTypes } from '../lib/campaignTypes'
import { ExternalLink, X } from 'lucide-react'

interface Lead {
  id: string
  campaignId: string
  campaign: { name: string; campaignType: string | null }
  businessName: string
  website: string | null
  email: string | null
  phone: string | null
  emailStatus: string
  funnelStage: string
  scrapedContext: string | null
  instagramUrl: string | null
  facebookUrl: string | null
  dmSentAt: string | null
  fitScore: number | null
  leadType: string | null
  fitReason: string | null
  sequences: { id: string; stepNumber: number; subject: string; body: string; status: string; sentAt: string | null }[]
}

const PAGE = 50
const input = 'border border-gray-300 rounded-lg px-3 py-1.5 text-sm bg-white'
const button = 'border border-gray-300 rounded-lg px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-40'

const usable = (l: Lead) => l.emailStatus === 'VALID' || l.emailStatus === 'RISKY'

const DAY = 24 * 60 * 60 * 1000
// Must match STEP2_DELAY_DAYS and STEP3_DELAY_DAYS on the server
const FOLLOW_UP_DAYS: Record<number, number> = { 2: 3, 3: 7 }

/** Date of the next scheduled follow-up, or null when none is left. */
function nextFollowUp(l: Lead): Date | null {
  const first = l.sequences.find((s) => s.stepNumber === 1)?.sentAt
  const next = l.sequences.find((s) => s.stepNumber > 1 && !s.sentAt && s.status === 'APPROVED')
  return first && next ? new Date(new Date(first).getTime() + FOLLOW_UP_DAYS[next.stepNumber] * DAY) : null
}

const QUICK: Record<string, { label: string; test: (l: Lead) => boolean; steps?: StepKey[] }> = {
  all: { label: 'All', test: () => true },
  good: { label: 'Good fit (60+)', test: (l) => (l.fitScore ?? 0) >= 60, steps: ['leads'] },
  ready: { label: 'Ready to approve', test: (l) => (l.fitScore ?? 0) >= 60 && usable(l), steps: ['leads'] },
  weak: { label: 'Weak fit', test: (l) => l.fitScore !== null && l.fitScore < 40, steps: ['leads'] },
  noemail: { label: 'No email', test: (l) => !l.email, steps: ['leads'] },
  written: { label: 'Ready to send', test: (l) => l.funnelStage === 'COPY_APPROVED', steps: ['review'] },
  today: { label: 'Follow-up due today', test: (l) => { const d = nextFollowUp(l); return !!d && d.getTime() <= Date.now() + DAY }, steps: ['followup'] },
  dm: { label: 'No reply: send DM', test: needsDm, steps: ['followup'] },
  failed: { label: 'Send failed', test: (l) => l.sequences.some((s) => s.status === 'FAILED'), steps: ['followup'] },
}

const ACTIONS: Record<string, { label: string; done: string; danger?: boolean; confirm?: string }> = {
  approve: { label: 'Approve & write emails', done: 'approved. AI is writing their emails; see Email Review.' },
  send: { label: 'Send emails', done: 'queued. See Follow-up.', confirm: 'Send real emails to these leads?' },
  replied: { label: 'Mark replied', done: 'moved to Replied.' },
  booked: { label: 'Mark booked', done: 'moved to Booked.' },
  converted: { label: 'Mark converted', done: 'moved to Converted.' },
  closed: { label: 'Not interested', done: 'closed. They will not be emailed again.', danger: true },
  delete: { label: 'Delete', done: 'deleted.', danger: true, confirm: 'Delete these leads? This cannot be undone.' },
}

const STEP_ACTIONS: Record<StepKey | 'all', string[]> = {
  all: ['approve', 'delete'],
  leads: ['approve', 'delete'],
  review: ['send', 'delete'],
  followup: ['replied', 'booked', 'converted', 'closed'],
  replied: ['booked', 'converted', 'closed'],
  booked: ['converted', 'closed'],
  converted: [],
  closed: ['delete'],
}

function actionClass(name: string) {
  return ACTIONS[name].danger
    ? 'text-red-500 text-sm hover:underline disabled:opacity-40'
    : 'bg-green-600 text-white px-4 py-1.5 rounded-lg text-sm font-medium hover:bg-green-700 disabled:opacity-40'
}

function FollowUp({ lead }: { lead: Lead }) {
  const sent = lead.sequences.filter((s) => s.sentAt)
  const last = sent[sent.length - 1]?.sentAt
  const next = nextFollowUp(lead)
  return (
    <div className="text-xs text-gray-600">
      <div className="font-medium">{sent.length} of {lead.sequences.length} sent</div>
      {last && <div>Last: {new Date(last).toLocaleDateString()}</div>}
      {next && <div>Next: {next.toLocaleDateString()}</div>}
      {lead.sequences.some((s) => s.status === 'FAILED') && <div className="text-red-600">Send failed</div>}
    </div>
  )
}

function Score({ value }: { value: number | null }) {
  if (value === null) return <span className="text-xs text-gray-300">not scored</span>
  const color = value >= 60 ? 'bg-green-100 text-green-700' : value >= 40 ? 'bg-yellow-100 text-yellow-700' : 'bg-red-100 text-red-600'
  return <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${color}`}>{value}</span>
}

export function Leads({ step }: { step?: StepKey }) {
  const info = STEPS.find((x) => x.key === step)
  const actions = STEP_ACTIONS[step ?? 'all']
  const { id: routeCampaign } = useParams<{ id: string }>()
  const queryClient = useQueryClient()
  const [campaignId, setCampaignId] = useState(routeCampaign ?? '')
  const [search, setSearch] = useState('')
  const [quick, setQuick] = useState('all')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [openId, setOpenId] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [adding, setAdding] = useState(false)
  const [leadType, setLeadType] = useState('')
  const types = useCampaignTypes()
  // Scored as something this kind of campaign is not looking for
  const wrongType = (l: Lead) => {
    const wanted = types.find((t) => t.key === typeKey(l.campaign))?.leadTypes
    return !!wanted && l.fitScore !== null && !!l.leadType && !wanted.includes(l.leadType)
  }

  const { data: all = [], isLoading, isError } = useQuery<Lead[]>({ queryKey: ['leads'], queryFn: getAllLeads, refetchInterval: 8000 })
  const { data: campaigns = [] } = useQuery<{ id: string; name: string; _count: { leads: number } }[]>({ queryKey: ['campaigns'], queryFn: getCampaigns })

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['leads'] })
  const fail = () => setNotice('That did not work. Please try again.')

  const bulk = useMutation({
    mutationFn: ({ ids, action }: { ids: string[]; action: string }) => bulkLeads(ids, action),
    onSuccess: (r: { done: number; skipped: number }, { action }) => {
      setNotice(`${r.done} ${ACTIONS[action].done}${r.skipped ? ` ${r.skipped} skipped (not eligible or over today's limit).` : ''}`)
      setSelected(new Set())
      setOpenId(null)
      refresh()
    },
    onError: (err: { response?: { data?: { message?: string } } }) => setNotice(err.response?.data?.message ?? 'That did not work. Please try again.'),
  })
  const score = useMutation({
    mutationFn: async (ids: string[]) => (await Promise.all(ids.map(scoreLeads))).reduce((n, r: { queued: number }) => n + r.queued, 0),
    onSuccess: (queued: number) => setNotice(queued ? `Scoring ${queued} leads. Scores appear here as they are ready.` : 'Every lead with website text is already scored.'),
    onError: fail,
  })
  const socials = useMutation({
    mutationFn: async (ids: string[]) => (await Promise.all(ids.map(findSocials))).reduce((n, r: { queued: number }) => n + r.queued, 0),
    onSuccess: (queued: number) => setNotice(`Checking ${queued} websites for Instagram and Facebook.`),
    onError: fail,
  })

  const inStep = all.filter((l) => !info || (info.stages as readonly string[]).includes(l.funnelStage))
  const inCampaign = inStep.filter((l) => !campaignId || l.campaignId === campaignId)
  const needle = search.trim().toLowerCase()
  const sorting = !step || step === 'leads'
  const wrong = sorting ? inCampaign.filter(wrongType) : []
  const pool = quick === 'wrong' ? wrong : sorting ? inCampaign.filter((l) => !wrongType(l)) : inCampaign
  const rows = pool.filter((l) => (quick === 'wrong' || QUICK[quick].test(l)) && (!leadType || l.leadType === leadType) && (!needle || `${l.businessName} ${l.website} ${l.email} ${l.leadType}`.toLowerCase().includes(needle)))
  const pages = Math.max(1, Math.ceil(rows.length / PAGE))
  const current = Math.min(page, pages - 1)
  const visible = rows.slice(current * PAGE, current * PAGE + PAGE)
  // Only what is still in the filtered list can be acted on
  const chosen = rows.filter((l) => selected.has(l.id))
  const open = all.find((l) => l.id === openId)
  const scope = campaignId ? [campaignId] : campaigns.map((c) => c.id)

  const toggle = (ids: string[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev)
      ids.forEach((id) => (on ? next.add(id) : next.delete(id)))
      return next
    })
  const pick = (fn: () => void) => { fn(); setPage(0); setSelected(new Set()) }

  const run = (name: string, ids: string[]) => {
    const ask = ACTIONS[name].confirm
    if (!ask || confirm(`${ask} (${ids.length})`)) bulk.mutate({ ids, action: name })
  }

  const exportCsv = () =>
    downloadCsv(`${step ?? 'leads'}.csv`, [
      ['#', 'Business', 'Type', 'Fit', 'Why', 'Website', 'Email', 'Email status', 'Phone', 'Instagram', 'Facebook', 'Stage', 'Campaign'],
      ...(chosen.length ? chosen : rows).map((l, i) => [i + 1, l.businessName, l.leadType, l.fitScore, l.fitReason, l.website, l.email, l.emailStatus, l.phone, l.instagramUrl, l.facebookUrl, l.funnelStage, l.campaign.name]),
    ])

  return (
    <div className="p-6 space-y-4">
      {/* The pipeline, left to right */}
      <nav className="flex flex-wrap items-center gap-1 text-sm">
        {STEPS.map((x, i) => (
          <React.Fragment key={x.key}>
            {i > 0 && <span className="text-gray-300">{x.key === 'closed' ? '|' : '›'}</span>}
            <NavLink to={x.path} className={({ isActive }) => `px-3 py-1 rounded-lg ${isActive ? 'bg-brand-500 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>
              {x.label} <b>{all.filter((l) => (x.stages as readonly string[]).includes(l.funnelStage)).length}</b>
            </NavLink>
          </React.Fragment>
        ))}
      </nav>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{info?.label ?? 'Campaign leads'}</h1>
          <p className="text-gray-500 text-sm mt-1">{info?.help ?? 'Every stage of this campaign.'} {inCampaign.length} leads.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(!step || step === 'leads') && (
            <>
              <button className="bg-brand-500 text-white rounded-lg px-3 py-1.5 text-sm font-medium" onClick={() => setAdding(true)}>+ Add / upload leads</button>
              <button className={button} disabled={score.isPending || !scope.length} onClick={() => score.mutate(scope)}>Score leads with AI</button>
              <button className={button} disabled={socials.isPending || !scope.length} onClick={() => socials.mutate(scope)}>Find Instagram / Facebook</button>
            </>
          )}
          <button className={button} disabled={!rows.length} onClick={exportCsv}>Download CSV</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <select className={input} value={campaignId} onChange={(e) => pick(() => setCampaignId(e.target.value))}>
          <option value="">All campaigns</option>
          {campaigns.map((c, i) => <option key={c.id} value={c.id}>{i + 1}. {c.name} ({c._count.leads})</option>)}
        </select>
        <input className={`${input} w-64`} placeholder="Search name, website, email, type" value={search} onChange={(e) => pick(() => setSearch(e.target.value))} />
        {Object.entries(QUICK).filter(([, f]) => !f.steps || (step && f.steps.includes(step))).map(([key, f]) => (
          <button key={key} onClick={() => pick(() => setQuick(key))} className={`px-3 py-1 rounded-full text-xs font-medium ${quick === key ? 'bg-brand-500 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
            {f.label} ({(sorting ? inCampaign.filter((l) => !wrongType(l)) : inCampaign).filter(f.test).length})
          </button>
        ))}
        {wrong.length > 0 && (
          <button onClick={() => pick(() => setQuick('wrong'))} className={`px-3 py-1 rounded-full text-xs font-medium ${quick === 'wrong' ? 'bg-brand-500 text-white' : 'bg-red-50 text-red-600'}`}>
            Wrong type, hidden ({wrong.length})
          </button>
        )}
        <select className={input} aria-label="Lead type" value={leadType} onChange={(e) => pick(() => setLeadType(e.target.value))}>
          <option value="">All lead types</option>
          {[...new Set(inCampaign.map((l) => l.leadType).filter(Boolean) as string[])].sort().map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
        </select>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <span className="font-semibold text-gray-900">{chosen.length} selected</span>
        {rows.length > chosen.length && <button className="text-brand-500 hover:underline" onClick={() => toggle(rows.map((l) => l.id), true)}>Select all {rows.length}</button>}
        {chosen.length > 0 && <button className="text-gray-500 hover:underline" onClick={() => setSelected(new Set())}>Clear</button>}
        {actions.map((name) => (
          <button key={name} className={actionClass(name)} disabled={!chosen.length || bulk.isPending} onClick={() => run(name, chosen.map((l) => l.id))}>
            {ACTIONS[name].label}
          </button>
        ))}
        {notice && <span className="text-gray-600">{notice}</span>}
      </div>

      <div className="bg-white rounded-lg border border-gray-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-gray-400 uppercase border-b border-gray-100 bg-gray-50 text-left">
              <th className="px-3 py-3"><input type="checkbox" aria-label="Select this page" checked={visible.length > 0 && visible.every((l) => selected.has(l.id))} onChange={(e) => toggle(visible.map((l) => l.id), e.target.checked)} /></th>
              <th className="px-2 py-3">#</th>
              <th className="px-3 py-3">Business</th>
              <th className="px-3 py-3">Fit</th>
              <th className="px-3 py-3">Email</th>
              <th className="px-3 py-3">Social</th>
              <th className="px-3 py-3">{step === 'followup' ? 'Emails' : step === 'review' ? 'First email' : 'Stage'}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((l, i) => (
              <tr key={l.id} className={`border-b border-gray-50 align-top ${selected.has(l.id) ? 'bg-indigo-50' : 'hover:bg-gray-50'}`}>
                <td className="px-3 py-3"><input type="checkbox" aria-label={`Select ${l.businessName}`} checked={selected.has(l.id)} onChange={(e) => toggle([l.id], e.target.checked)} /></td>
                <td className="px-2 py-3 text-gray-400">{current * PAGE + i + 1}</td>
                <td className="px-3 py-3 max-w-xs">
                  <button onClick={() => setOpenId(l.id)} className="font-medium text-gray-900 hover:text-brand-500 text-left">{l.businessName}</button>
                  <div className="text-xs text-gray-400">{l.website?.replace(/^https?:\/\//, '')}{l.leadType ? ` · ${l.leadType.replace(/_/g, ' ')}` : ''}</div>
                </td>
                <td className="px-3 py-3"><Score value={l.fitScore} /></td>
                <td className="px-3 py-3">
                  <div className="text-xs text-gray-600">{l.email ?? '—'}</div>
                  {l.email && <EmailStatusBadge status={l.emailStatus} />}
                </td>
                <td className="px-3 py-3"><SocialCell lead={l} /></td>
                <td className="px-3 py-3">
                  {step === 'followup' ? <FollowUp lead={l} /> : step === 'review' ? (
                    l.sequences[0]
                      ? <button onClick={() => setOpenId(l.id)} className="text-xs text-left text-brand-500 hover:underline max-w-xs">{l.sequences[0].subject}</button>
                      : <span className="text-xs text-gray-400">AI is writing...</span>
                  ) : <FunnelStageBadge stage={l.funnelStage} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {isLoading && <div className="p-8 text-center text-gray-400">Loading leads...</div>}
        {isError && <div className="p-8 text-center text-red-600">Could not load leads.</div>}
        {!isLoading && !isError && rows.length === 0 && <div className="p-8 text-center text-gray-400">No leads match. Change the filter, or <Link to="/campaigns/new" className="text-brand-500">start a campaign</Link>.</div>}
      </div>

      {rows.length > PAGE && (
        <div className="flex items-center gap-3 text-sm text-gray-600">
          <button className={button} disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
          Page {current + 1} of {pages}
          <button className={button} disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
        </div>
      )}

      {adding && <AddLeads campaigns={campaigns} initial={campaignId} onClose={() => setAdding(false)} />}
      {open && <Detail key={open.id} lead={open} onClose={() => setOpenId(null)} onSaved={refresh} actions={actions} onAction={(name) => run(name, [open.id])} />}
    </div>
  )
}

function Detail({ lead, actions, onClose, onSaved, onAction }: { lead: Lead; actions: string[]; onClose: () => void; onSaved: () => void; onAction: (a: string) => void }) {
  const [email, setEmail] = useState(lead.email ?? '')
  const save = useMutation({ mutationFn: () => updateLead(lead.id, { email: email.trim() }), onSuccess: onSaved })

  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-md bg-white border-l border-gray-200 shadow-xl overflow-y-auto p-5 space-y-4 z-20">
      <div className="flex justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900">{lead.businessName}</h2>
          <div className="text-xs text-gray-400">{lead.campaign.name}</div>
        </div>
        <button onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      <div className="flex items-center gap-2"><Score value={lead.fitScore} /><FunnelStageBadge stage={lead.funnelStage} /></div>
      {lead.fitReason && <p className="text-sm text-gray-700">{lead.fitReason}</p>}
      {lead.website && /^https?:\/\//.test(lead.website) && (
        <a href={lead.website} target="_blank" rel="noopener noreferrer" className="text-sm text-brand-500 flex items-center gap-1">{lead.website} <ExternalLink size={12} /></a>
      )}
      {lead.phone && <div className="text-sm text-gray-600">Phone: {lead.phone}</div>}
      <div>
        <label className="text-xs font-medium text-gray-500 uppercase">Email</label>
        <div className="flex gap-2 mt-1">
          <input className={`${input} flex-1`} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <button className={button} disabled={save.isPending || !email.trim() || email === lead.email} onClick={() => save.mutate()}>Save</button>
        </div>
        {save.isError && <div className="text-xs text-red-600 mt-1">Enter a valid email address.</div>}
      </div>
      <SocialCell lead={lead} />
      <div className="flex flex-wrap items-center gap-3">
        {actions.map((name) => (
          <button key={name} className={actionClass(name)} onClick={() => onAction(name)}>{ACTIONS[name].label}</button>
        ))}
      </div>
      {lead.sequences.map((s) => (
        <div key={s.id} className="border border-gray-200 rounded-lg p-3 text-sm">
          <div className="text-xs text-gray-400">Email {s.stepNumber} · {s.sentAt ? `sent ${new Date(s.sentAt).toLocaleDateString()}` : s.status.toLowerCase()}</div>
          <div className="font-medium text-gray-900">{s.subject}</div>
          <div className="whitespace-pre-wrap text-gray-600 mt-1">{s.body}</div>
        </div>
      ))}
      {lead.scrapedContext && (
        <div>
          <div className="text-xs font-medium text-gray-500 uppercase">From their website</div>
          <p className="text-xs text-gray-600 mt-1 leading-relaxed">{lead.scrapedContext.slice(0, 700)}</p>
        </div>
      )}
    </div>
  )
}
