import React, { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getCampaign, getCampaignLeads, launchCampaign } from '../api/client'
import { ChevronDown, ChevronUp, Rocket } from 'lucide-react'

interface Sequence {
  id: string
  stepNumber: number
  subject: string
  body: string
  status: string
}

interface Lead {
  id: string
  businessName: string
  email: string | null
  sequences: Sequence[]
}

export function CopyPreview() {
  const { id: campaignId } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [expandedLeadId, setExpandedLeadId] = useState<string | null>(null)
  const [expandedStep, setExpandedStep] = useState<Record<string, number>>({})

  const { data: campaign } = useQuery({
    queryKey: ['campaign', campaignId],
    queryFn: () => getCampaign(campaignId!),
    enabled: !!campaignId,
  })

  const { data: leads = [], isLoading } = useQuery({
    queryKey: ['campaign-leads-with-sequences', campaignId],
    queryFn: () => getCampaignLeads(campaignId!),
    enabled: !!campaignId,
    refetchInterval: 5000, // poll while AI generates
  })

  const leadsWithCopy = leads.filter((l: Lead) => l.sequences?.length >= 3)

  const mutation = useMutation({
    mutationFn: () => launchCampaign(campaignId!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['campaigns'] })
      navigate('/')
    },
  })

  return (
    <div className="p-6 space-y-5">
      <div>
        <div className="text-xs text-gray-400 uppercase font-medium mb-1">Gate #2 — Copy Review & Approval</div>
        <h1 className="text-2xl font-bold text-gray-900">{campaign?.name ?? 'Campaign'}</h1>
        <p className="text-gray-500 text-sm mt-1">
          Review AI-generated email sequences before launching. {leadsWithCopy.length} of {leads.length} sequences ready.
        </p>
      </div>

      {/* Launch button */}
      <div className="flex items-center gap-4">
        <button
          onClick={() => mutation.mutate()}
          disabled={mutation.isPending || leadsWithCopy.length === 0}
          className="flex items-center gap-2 bg-green-600 text-white px-6 py-2 rounded-lg text-sm font-medium hover:bg-green-700 disabled:opacity-50 transition-colors"
        >
          <Rocket size={16} />
          {mutation.isPending ? 'Launching...' : `Approve Sequence & Launch Campaign`}
        </button>
        {leadsWithCopy.length === 0 && !isLoading && (
          <span className="text-sm text-yellow-600">⏳ AI is still generating sequences...</span>
        )}
      </div>

      {mutation.isSuccess && (
        <div className="bg-green-50 border border-green-200 text-green-700 text-sm px-4 py-3 rounded-lg">
          🚀 Campaign launched! Emails are being queued for delivery.
        </div>
      )}

      {/* Lead previews */}
      {isLoading ? (
        <div className="text-center text-gray-400 p-8">Loading sequences...</div>
      ) : (
        <div className="space-y-3">
          {leadsWithCopy.map((lead: Lead, index: number) => (
            <div key={lead.id} className="bg-white rounded-lg border border-gray-200">
              <button
                className="w-full px-5 py-4 flex items-center justify-between hover:bg-gray-50"
                onClick={() => setExpandedLeadId(expandedLeadId === lead.id ? null : lead.id)}
              >
                <div className="text-left">
                  <div className="font-medium text-gray-900">{index + 1}. {lead.businessName}</div>
                  <div className="text-xs text-gray-400">{lead.email}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-gray-400">{lead.sequences.length} steps</span>
                  {expandedLeadId === lead.id ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                </div>
              </button>

              {expandedLeadId === lead.id && (
                <div className="border-t border-gray-100 p-5 space-y-4">
                  {/* Step tabs */}
                  <div className="flex gap-2">
                    {[1, 2, 3].map((step) => (
                      <button
                        key={step}
                        onClick={() => setExpandedStep((s) => ({ ...s, [lead.id]: step }))}
                        className={`px-3 py-1 rounded text-xs font-medium ${
                          (expandedStep[lead.id] ?? 1) === step
                            ? 'bg-brand-500 text-white'
                            : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                        }`}
                      >
                        Step {step} (Day {step === 1 ? '1' : step === 2 ? '3-4' : '7-8'})
                      </button>
                    ))}
                  </div>

                  {/* Step content */}
                  {lead.sequences
                    .filter((s: Sequence) => s.stepNumber === (expandedStep[lead.id] ?? 1))
                    .map((seq: Sequence) => (
                      <div key={seq.id} className="space-y-2">
                        <div>
                          <label className="text-xs font-medium text-gray-500 uppercase">Subject</label>
                          <div className="mt-1 border border-gray-200 rounded px-3 py-2 text-sm text-gray-800 bg-gray-50">
                            {seq.subject}
                          </div>
                        </div>
                        <div>
                          <label className="text-xs font-medium text-gray-500 uppercase">Body</label>
                          <div className="mt-1 border border-gray-200 rounded px-3 py-2 text-sm text-gray-800 bg-gray-50 whitespace-pre-wrap leading-relaxed">
                            {seq.body}
                          </div>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
