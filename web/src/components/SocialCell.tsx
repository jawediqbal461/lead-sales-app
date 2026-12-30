import React, { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { draftDm, updateLead } from '../api/client'

interface SocialLead {
  id: string
  website: string | null
  instagramUrl: string | null
  facebookUrl: string | null
  dmSentAt: string | null
  funnelStage: string
  sequences?: { sentAt: string | null }[]
}

const NO_REPLY_DAYS = 3

const creatorPage = (lead: SocialLead) => (/^https:\/\/www\.(youtube|tiktok)\.com\//.test(lead.website ?? '') ? lead.website! : null)
const reachable = (lead: SocialLead) => !!(lead.instagramUrl || lead.facebookUrl || creatorPage(lead))

/** Emailed a few days ago, still silent and not yet messaged. */
export function needsDm(lead: SocialLead): boolean {
  if (lead.funnelStage !== 'CONTACTED' || lead.dmSentAt) return false
  if (!reachable(lead)) return false
  const cutoff = Date.now() - NO_REPLY_DAYS * 24 * 60 * 60 * 1000
  return !!lead.sequences?.some((s) => s.sentAt && new Date(s.sentAt).getTime() < cutoff)
}

export function SocialCell({ lead }: { lead: SocialLead }) {
  const queryClient = useQueryClient()
  const [message, setMessage] = useState('')
  const [copied, setCopied] = useState(false)

  const draft = useMutation({
    mutationFn: () => draftDm(lead.id),
    onSuccess: (data: { message: string }) => { setMessage(data.message); setCopied(false) },
  })
  const markSent = useMutation({
    mutationFn: (dmSentAt: string | null) => updateLead(lead.id, { dmSentAt }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['leads'] }),
  })

  if (!reachable(lead)) return <span className="text-xs text-gray-300">—</span>

  return (
    <div className="space-y-1 text-xs">
      <div className="flex gap-2">
        {creatorPage(lead) && <a href={creatorPage(lead)!} target="_blank" rel="noopener noreferrer" className="text-red-600 hover:underline">{lead.website!.includes('tiktok') ? 'TikTok' : 'YouTube'}</a>}
        {lead.instagramUrl && <a href={lead.instagramUrl} target="_blank" rel="noopener noreferrer" className="text-pink-600 hover:underline">Instagram</a>}
        {lead.facebookUrl && <a href={lead.facebookUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">Facebook</a>}
      </div>
      {needsDm(lead) && <div className="text-orange-600 font-medium">No reply: send a DM</div>}
      <div className="flex gap-2">
        <button onClick={() => draft.mutate()} disabled={draft.isPending} className="text-brand-500 hover:underline disabled:opacity-50">
          {draft.isPending ? 'Writing...' : 'Write DM'}
        </button>
        <button onClick={() => markSent.mutate(lead.dmSentAt ? null : new Date().toISOString())} className="text-gray-500 hover:underline">
          {lead.dmSentAt ? 'DM sent ✓' : 'Mark DM sent'}
        </button>
      </div>
      {draft.isError && <div className="text-red-600">Could not write the message. Try again.</div>}
      {message && (
        <div className="w-64 space-y-1">
          <textarea value={message} onChange={(e) => { setMessage(e.target.value); setCopied(false) }} rows={5} className="w-full border border-gray-300 rounded p-2" />
          <button onClick={() => navigator.clipboard.writeText(message).then(() => setCopied(true))} className="text-brand-500 hover:underline">
            {copied ? 'Copied ✓' : 'Copy'}
          </button>
        </div>
      )}
    </div>
  )
}
