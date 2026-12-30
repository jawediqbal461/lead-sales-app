import React, { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getCampaign, getCampaignLeads, approveLeads, findSocials } from '../api/client'
import { SocialCell, needsDm } from '../components/SocialCell'
import { downloadCsv } from '../lib/csv'
import { EmailStatusBadge, FunnelStageBadge } from '../components/ui/Badge'
import { CheckCircle, XCircle, ExternalLink } from 'lucide-react'

interface Lead {
  id: string
  businessName: string
  website: string | null
  email: string | null
  emailStatus: string
  funnelStage: string
  scrapedContext: string | null
  phone: string | null
  instagramUrl: string | null
  facebookUrl: string | null
  dmSentAt: string | null
  sequences?: { sentAt: string | null }[]
}

export function LeadAudit() {
  const { id: campaignId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [rejectedIds, setRejectedIds] = useState<Set<string>>(new Set())
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const { data: campaign } = useQuery({
    queryKey: ['campaign', campaignId],
    queryFn: () => getCampaign(campaignId!),
    enabled: !!campaignId,
  })

  const { data: leads = [], isLoading } = useQuery({
    queryKey: ['campaign-leads', campaignId],
    queryFn: () => getCampaignLeads(campaignId!),
    enabled: !!campaignId,
    refetchInterval: 5000, // leads keep arriving while discovery runs
  })

  const mutation = useMutation({
    mutationFn: (data: { approveAll?: boolean; rejectLeadIds?: string[]; approvedLeadIds?: string[] }) =>
      approveLeads(campaignId!, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['campaign', campaignId] })
      navigate(`/campaigns/${campaignId}/copy`)
    },
  })

  const [onlyDm, setOnlyDm] = useState(false)
  const socialsMutation = useMutation({ mutationFn: () => findSocials(campaignId!) })
  const tableLeads = onlyDm ? leads.filter(needsDm) : leads

  const exportCsv = () =>
    downloadCsv('leads.csv', [
      ['Business', 'Website', 'Email', 'Email status', 'Phone', 'Instagram', 'Facebook', 'Stage'],
      ...leads.map((l: Lead) => [l.businessName, l.website, l.email, l.emailStatus, l.phone, l.instagramUrl, l.facebookUrl, l.funnelStage]),
    ])

  const validLeads = leads.filter((l: Lead) => l.emailStatus === 'VALID' || l.emailStatus === 'RISKY')
  const shownLeads = leads.filter((l: Lead) => !rejectedIds.has(l.id))

  const handleApproveAll = () => {
    mutation.mutate({
      approveAll: true,
      rejectLeadIds: Array.from(rejectedIds),
    })
  }

  const handleApproveSelected = () => {
    const approvedIds = shownLeads
      .filter((l: Lead) => l.emailStatus === 'VALID' || l.emailStatus === 'RISKY')
      .map((l: Lead) => l.id)
    mutation.mutate({
      approvedLeadIds: approvedIds,
      rejectLeadIds: Array.from(rejectedIds),
    })
  }

  const toggleReject = (id: string) => {
    setRejectedIds((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  return (
    <div className="p-6 space-y-5">
      <div>
        <div className="text-xs text-gray-400 uppercase font-medium mb-1">Gate #1 — Lead Quality Review</div>
        <h1 className="text-2xl font-bold text-gray-900">{campaign?.name ?? 'Campaign'}</h1>
        <p className="text-gray-500 text-sm mt-1">
          Review scraped leads before generating AI email sequences. Remove low-quality leads, then approve.
        </p>
      </div>

      {/* Stats bar */}
      <div className="flex gap-6 text-sm">
        <div><span className="font-semibold text-gray-900">{leads.length}</span> <span className="text-gray-500">total leads</span></div>
        <div><span className="font-semibold text-green-600">{leads.filter((l: Lead) => l.emailStatus === 'VALID').length}</span> <span className="text-gray-500">valid emails</span></div>
        <div><span className="font-semibold text-yellow-600">{leads.filter((l: Lead) => l.emailStatus === 'RISKY').length}</span> <span className="text-gray-500">risky</span></div>
        <div><span className="font-semibold text-red-500">{leads.filter((l: Lead) => l.emailStatus === 'INVALID').length}</span> <span className="text-gray-500">invalid</span></div>
        <div><span className="font-semibold text-orange-500">{rejectedIds.size}</span> <span className="text-gray-500">manually rejected</span></div>
      </div>

      {/* Action buttons */}
      <div className="flex gap-3">
        <button
          onClick={handleApproveAll}
          disabled={mutation.isPending}
          className="bg-green-600 text-white px-5 py-2 rounded-lg text-sm font-medium hover:bg-green-700 disabled:opacity-50"
        >
          ✓ Approve All Valid & Generate AI Sequences
        </button>
        <button
          onClick={handleApproveSelected}
          disabled={mutation.isPending}
          className="bg-brand-500 text-white px-5 py-2 rounded-lg text-sm font-medium hover:bg-brand-600 disabled:opacity-50"
        >
          Approve Selected ({shownLeads.filter((l: Lead) => l.emailStatus === 'VALID' || l.emailStatus === 'RISKY').length})
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-sm">
        <button onClick={() => socialsMutation.mutate()} disabled={socialsMutation.isPending} className="border border-gray-300 rounded-lg px-4 py-1.5 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          Find Instagram / Facebook
        </button>
        <button onClick={exportCsv} disabled={leads.length === 0} className="border border-gray-300 rounded-lg px-4 py-1.5 text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          Download list (CSV)
        </button>
        <label className="flex items-center gap-2 text-gray-600">
          <input type="checkbox" checked={onlyDm} onChange={(e) => setOnlyDm(e.target.checked)} />
          Only leads waiting for a DM ({leads.filter(needsDm).length})
        </label>
        {socialsMutation.isSuccess && (
          <span className="text-gray-500">Checking {socialsMutation.data.queued} websites. Profiles appear as they are found.</span>
        )}
      </div>

      {mutation.isSuccess && (
        <div className="bg-green-50 border border-green-200 text-green-700 text-sm px-4 py-3 rounded-lg">
          ✓ Leads approved. AI sequences are being generated...
        </div>
      )}

      {/* Leads table */}
      {isLoading ? (
        <div className="bg-white rounded-lg border border-gray-200 p-8 text-center text-gray-400">Loading leads...</div>
      ) : (
        <div className="bg-white rounded-lg border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-400 uppercase border-b border-gray-100 bg-gray-50">
                <th className="px-4 py-3 text-left">Business</th>
                <th className="px-4 py-3 text-left">Email</th>
                <th className="px-4 py-3 text-left">Social</th>
                <th className="px-4 py-3 text-left">Email Status</th>
                <th className="px-4 py-3 text-left">Stage</th>
                <th className="px-4 py-3 text-left">Context</th>
                <th className="px-4 py-3 text-left">Action</th>
              </tr>
            </thead>
            <tbody>
              {tableLeads.map((lead: Lead) => (
                <React.Fragment key={lead.id}>
                  <tr className={`border-b border-gray-50 hover:bg-gray-50 ${rejectedIds.has(lead.id) ? 'opacity-40 line-through' : ''}`}>
                    <td className="px-4 py-3">
                      <div className="font-medium text-gray-900">{lead.businessName}</div>
                      {lead.website && (
                        <a href={lead.website} target="_blank" rel="noopener noreferrer" className="text-xs text-brand-500 flex items-center gap-1 hover:underline">
                          {lead.website.replace(/^https?:\/\//, '').slice(0, 30)} <ExternalLink size={10} />
                        </a>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600 text-xs">{lead.email ?? '—'}</td>
                    <td className="px-4 py-3"><SocialCell lead={lead} /></td>
                    <td className="px-4 py-3"><EmailStatusBadge status={lead.emailStatus} /></td>
                    <td className="px-4 py-3"><FunnelStageBadge stage={lead.funnelStage} /></td>
                    <td className="px-4 py-3">
                      {lead.scrapedContext ? (
                        <button
                          onClick={() => setExpandedId(expandedId === lead.id ? null : lead.id)}
                          className="text-xs text-brand-500 hover:underline"
                        >
                          {expandedId === lead.id ? 'Hide' : 'View context'}
                        </button>
                      ) : (
                        <span className="text-xs text-gray-300">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={() => toggleReject(lead.id)}
                        className={`text-xs flex items-center gap-1 ${rejectedIds.has(lead.id) ? 'text-green-600' : 'text-red-500'}`}
                      >
                        {rejectedIds.has(lead.id) ? (
                          <><CheckCircle size={12} /> Restore</>
                        ) : (
                          <><XCircle size={12} /> Reject</>
                        )}
                      </button>
                    </td>
                  </tr>
                  {expandedId === lead.id && (
                    <tr>
                      <td colSpan={7} className="px-4 pb-3">
                        <div className="bg-gray-50 rounded p-3 text-xs text-gray-600 leading-relaxed">
                          {lead.scrapedContext}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
