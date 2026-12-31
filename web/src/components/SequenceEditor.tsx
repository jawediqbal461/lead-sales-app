import React, { useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { getBrand, saveSequence } from '../api/client'
import { EmailPreview, errorText } from './EmailPreview'

interface Sequence {
  id: string
  stepNumber: number
  subject: string
  body: string
  status: string
  sentAt: string | null
}

export function SequenceEditor({ sequence, campaignType, businessName, onSaved }: { sequence: Sequence; campaignType: string; businessName: string; onSaved: () => void }) {
  const [subject, setSubject] = useState(sequence.subject)
  const [body, setBody] = useState(sequence.body)
  const [preview, setPreview] = useState(false)
  const { data: brand } = useQuery<{ coldStyle: 'plain' | 'branded' }>({ queryKey: ['brand'], queryFn: getBrand })
  const save = useMutation({ mutationFn: () => saveSequence(sequence.id, { subject, body }), onSuccess: onSaved })
  const editable = !sequence.sentAt && (sequence.status === 'DRAFT' || sequence.status === 'APPROVED')
  const changed = subject !== sequence.subject || body !== sequence.body
  const field = 'w-full border border-gray-300 rounded-lg px-2 py-1.5 text-sm disabled:bg-gray-50'

  return (
    <div className="border border-gray-200 rounded-lg p-3 space-y-2 text-sm">
      <div className="text-xs text-gray-400">Email {sequence.stepNumber} · {sequence.sentAt ? `sent ${new Date(sequence.sentAt).toLocaleDateString()}` : sequence.status.toLowerCase()}</div>
      <input className={`${field} font-medium`} aria-label={`Email ${sequence.stepNumber} subject`} value={subject} disabled={!editable} onChange={(e) => setSubject(e.target.value)} />
      <textarea className={field} rows={7} aria-label={`Email ${sequence.stepNumber} text`} value={body} disabled={!editable} onChange={(e) => setBody(e.target.value)} />
      <div className="flex items-center gap-3">
        {editable && <button className="bg-green-600 text-white px-3 py-1 rounded-lg text-xs font-medium disabled:opacity-40" disabled={!changed || save.isPending} onClick={() => save.mutate()}>Save</button>}
        <button className="text-xs text-brand-500 hover:underline" onClick={() => setPreview((p) => !p)}>{preview ? 'Hide preview' : 'Preview and test'}</button>
        {save.isSuccess && !changed && <span className="text-xs text-gray-500">Saved</span>}
        {save.isError && <span className="text-xs text-red-600">{errorText(save.error)}</span>}
      </div>
      {preview && brand && <EmailPreview draft={{ subject, body, style: brand.coldStyle, kind: 'cold', campaignType, businessName }} />}
    </div>
  )
}
