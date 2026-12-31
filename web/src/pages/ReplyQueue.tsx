import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getReplies, sendReply, dismissReply, updateReply } from '../api/client'
import { IntentBadge } from '../components/ui/Badge'
import { Send, X, Edit3, Check } from 'lucide-react'
import { EmailPreview, errorText } from '../components/EmailPreview'

interface Reply {
  id: string
  incomingSubject: string
  incomingText: string
  aiIntent: string
  aiDraftReply: string | null
  reviewStatus: string
  createdAt: string
  lead: {
    id: string
    businessName: string
    email: string | null
    website: string | null
  }
}

export function ReplyQueue() {
  const queryClient = useQueryClient()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [statusFilter, setStatusFilter] = useState('PENDING_HUMAN')
  const [previewId, setPreviewId] = useState<string | null>(null)
  const [styles, setStyles] = useState<Record<string, 'plain' | 'branded'>>({})
  // Warm answers get the branded template unless the user picks otherwise
  const styleOf = (r: Reply) => styles[r.id] ?? (['INTERESTED', 'OBJECTION', 'PRICE_QUERY'].includes(r.aiIntent) ? 'branded' : 'plain')
  const textOf = (r: Reply) => (editingId === r.id ? editText : r.aiDraftReply ?? '')

  const { data: replies = [], isLoading } = useQuery({
    queryKey: ['replies', statusFilter],
    queryFn: () => getReplies(statusFilter),
    refetchInterval: 10000,
  })

  const sendMutation = useMutation({
    mutationFn: ({ id, edited, style }: { id: string; edited?: string; style: string }) => sendReply(id, edited, style),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['replies'] }),
  })

  const dismissMutation = useMutation({
    mutationFn: (id: string) => dismissReply(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['replies'] }),
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, text }: { id: string; text: string }) => updateReply(id, text),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['replies'] }),
  })

  const startEdit = (reply: Reply) => {
    setEditingId(reply.id)
    setEditText(reply.aiDraftReply ?? '')
  }

  const saveEdit = async (id: string) => {
    await updateMutation.mutateAsync({ id, text: editText })
    setEditingId(null)
  }

  return (
    <div className="p-6 space-y-5">
      <div>
        <div className="text-xs text-gray-400 uppercase font-medium mb-1">Gate #3 — Reply Triage</div>
        <h1 className="text-2xl font-bold text-gray-900">Reply Queue</h1>
        <p className="text-gray-500 text-sm mt-1">Review AI-classified replies and approve or edit draft responses.</p>
      </div>

      {/* Status filter */}
      <div className="flex gap-2">
        {[
          { value: 'PENDING_HUMAN', label: 'Pending' },
          { value: 'APPROVED_SENT', label: 'Sent' },
          { value: 'EDITED_SENT', label: 'Edited & Sent' },
          { value: 'DISMISSED', label: 'Dismissed' },
        ].map((f) => (
          <button
            key={f.value}
            onClick={() => setStatusFilter(f.value)}
            className={`px-3 py-1 rounded-full text-xs font-medium ${
              statusFilter === f.value ? 'bg-brand-500 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="text-center text-gray-400 p-8">Loading replies...</div>
      ) : replies.length === 0 ? (
        <div className="bg-white rounded-lg border border-gray-200 p-12 text-center">
          <div className="text-4xl mb-3">📭</div>
          <div className="text-gray-500 text-sm">No replies in this queue</div>
        </div>
      ) : (
        <div className="space-y-4">
          {replies.map((reply: Reply) => (
            <div key={reply.id} className="bg-white rounded-lg border border-gray-200 p-5 space-y-4">
              {/* Header */}
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-gray-900">{reply.lead.businessName}</span>
                    <IntentBadge intent={reply.aiIntent} />
                  </div>
                  <div className="text-xs text-gray-400 mt-0.5">
                    {reply.lead.email} · {new Date(reply.createdAt).toLocaleDateString()}
                  </div>
                </div>
              </div>

              {/* Their message */}
              <div>
                <div className="text-xs font-medium text-gray-500 uppercase mb-1">Their Reply: {reply.incomingSubject}</div>
                <div className="bg-gray-50 rounded px-3 py-2 text-sm text-gray-700 leading-relaxed max-h-32 overflow-y-auto">
                  {reply.incomingText}
                </div>
              </div>

              {/* AI Draft */}
              <div>
                <div className="text-xs font-medium text-gray-500 uppercase mb-1">AI Draft Reply</div>
                {editingId === reply.id ? (
                  <div className="space-y-2">
                    <textarea
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      rows={5}
                      className="w-full border border-brand-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 resize-none"
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() => saveEdit(reply.id)}
                        className="flex items-center gap-1 bg-brand-500 text-white px-3 py-1 rounded text-xs"
                      >
                        <Check size={12} /> Save
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className="flex items-center gap-1 border border-gray-300 text-gray-600 px-3 py-1 rounded text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="bg-blue-50 border border-blue-100 rounded px-3 py-2 text-sm text-gray-700 leading-relaxed whitespace-pre-wrap">
                    {reply.aiDraftReply ?? '—'}
                  </div>
                )}
              </div>

              {/* Actions */}
              {reply.reviewStatus === 'PENDING_HUMAN' && (
                <div className="flex gap-2 flex-wrap">
                  <button
                    onClick={() => sendMutation.mutate({ id: reply.id, edited: editingId === reply.id ? editText : undefined, style: styleOf(reply) })}
                    disabled={sendMutation.isPending}
                    className="flex items-center gap-1 bg-green-600 text-white px-4 py-1.5 rounded-lg text-xs font-medium hover:bg-green-700 disabled:opacity-50"
                  >
                    <Send size={12} /> Approve & Send
                  </button>
                  {editingId !== reply.id && (
                    <button
                      onClick={() => {
                        startEdit(reply)
                        // Also send after editing via "Save & Send"
                      }}
                      className="flex items-center gap-1 border border-gray-300 text-gray-700 px-4 py-1.5 rounded-lg text-xs font-medium hover:bg-gray-50"
                    >
                      <Edit3 size={12} /> Edit Draft
                    </button>
                  )}
                  {editingId === reply.id && (
                    <button
                      onClick={() => sendMutation.mutate({ id: reply.id, edited: editText, style: styleOf(reply) })}
                      disabled={sendMutation.isPending}
                      className="flex items-center gap-1 bg-brand-500 text-white px-4 py-1.5 rounded-lg text-xs font-medium hover:bg-brand-600"
                    >
                      <Send size={12} /> Send Edited Version
                    </button>
                  )}
                  <button
                    onClick={() => dismissMutation.mutate(reply.id)}
                    disabled={dismissMutation.isPending}
                    className="flex items-center gap-1 border border-red-200 text-red-500 px-4 py-1.5 rounded-lg text-xs font-medium hover:bg-red-50"
                  >
                    <X size={12} /> Dismiss
                  </button>
                </div>
              )}

              {reply.reviewStatus === 'PENDING_HUMAN' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-3 text-xs text-gray-600">
                    <label>
                      Look:{' '}
                      <select className="border border-gray-300 rounded px-2 py-1 bg-white" value={styleOf(reply)} onChange={(e) => setStyles((s) => ({ ...s, [reply.id]: e.target.value as 'plain' | 'branded' }))}>
                        <option value="branded">Branded with button</option>
                        <option value="plain">Plain</option>
                      </select>
                    </label>
                    <button className="text-brand-500 hover:underline" onClick={() => setPreviewId(previewId === reply.id ? null : reply.id)}>
                      {previewId === reply.id ? 'Hide preview' : 'Preview and test'}
                    </button>
                  </div>
                  {sendMutation.isError && <p className="text-xs text-red-600">{errorText(sendMutation.error)}</p>}
                  {previewId === reply.id && textOf(reply) && (
                    <EmailPreview draft={{ subject: `Re: ${reply.incomingSubject}`, body: textOf(reply), style: styleOf(reply), kind: 'reply', intent: reply.aiIntent, businessName: reply.lead.businessName }} />
                  )}
                </div>
              )}

              {reply.reviewStatus !== 'PENDING_HUMAN' && (
                <div className="text-xs text-gray-400">
                  Status: <span className="font-medium">{reply.reviewStatus.replace('_', ' ')}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
