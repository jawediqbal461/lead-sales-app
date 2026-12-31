import React, { useEffect, useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { previewEmail, testEmail } from '../api/client'

export interface Draft {
  subject: string
  body: string
  style: 'plain' | 'branded'
  kind: 'cold' | 'reply'
  campaignType?: string
  businessName?: string
  intent?: string
  brand?: unknown
}

export const errorText = (err: unknown) =>
  (err as { response?: { data?: { message?: string } } }).response?.data?.message ?? 'That did not work. Please try again.'

/** The email exactly as it will be sent, with a way to mail it to yourself first. */
export function EmailPreview({ draft }: { draft: Draft }) {
  const [to, setTo] = useState('')
  const [settled, setSettled] = useState(draft)
  const key = JSON.stringify(draft)

  // Wait for typing to stop before asking the server to render again
  useEffect(() => {
    const timer = setTimeout(() => setSettled(draft), 400)
    return () => clearTimeout(timer)
  }, [key])

  const { data } = useQuery<{ html: string; subject: string; blocked: boolean; fromName: string }>({
    queryKey: ['email-preview', settled],
    queryFn: () => previewEmail(settled),
    placeholderData: (previous) => previous,
  })
  const test = useMutation({ mutationFn: () => testEmail({ ...draft, to }) })

  return (
    <div className="space-y-2">
      {data && (
        <div className="border border-gray-200 rounded-lg overflow-hidden">
          <div className="bg-gray-50 border-b border-gray-200 px-3 py-2 text-xs text-gray-600">
            <div>From: <b>{data.fromName}</b></div>
            {data.subject && <div>Subject: <b>{data.subject}</b></div>}
          </div>
          {data.blocked && <div className="bg-red-50 text-red-700 text-xs px-3 py-2">This text still has a placeholder and will not be sent.</div>}
          <iframe title="Email preview" sandbox="" srcDoc={data.html} className="w-full h-96 bg-white" />
        </div>
      )}
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); test.mutate() }}>
        <input type="email" required value={to} onChange={(e) => setTo(e.target.value)} placeholder="Your own email" aria-label="Send a test to" className="flex-1 border border-gray-300 rounded-lg px-3 py-1.5 text-sm" />
        <button type="submit" disabled={test.isPending} className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-40">
          {test.isPending ? 'Sending...' : 'Send test to me'}
        </button>
      </form>
      {test.isSuccess && <p className="text-xs text-green-700">Test sent. Check your inbox and spam folder.</p>}
      {test.isError && <p className="text-xs text-red-600">{errorText(test.error)}</p>}
    </div>
  )
}
