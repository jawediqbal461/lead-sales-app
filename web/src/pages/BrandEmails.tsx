import React, { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getBrand, saveBrand } from '../api/client'
import { EmailPreview, errorText } from '../components/EmailPreview'

type Brand = Record<string, string>

const FIELDS: [string, string][] = [
  ['senderName', 'Sender name'], ['productName', 'Product name'], ['logoUrl', 'Logo link'], ['websiteUrl', 'Website'],
  ['signupUrl', 'Sign up page'], ['pricingUrl', 'Pricing page'], ['affiliateUrl', 'Affiliate page'], ['bookingUrl', 'Booking page (optional)'],
  ['postalAddress', 'Postal address (optional)'],
]
const SAMPLE = {
  cold: 'Hi Acme team,\n\nYour guides on technical SEO are clear and practical.\n\nFlux N Pro puts keyword research, site audits and AI writing in one dashboard, so there is less switching between tools.\n\nWould a short look be useful?',
  reply: 'Hi,\n\nThanks for your interest. You can start on the free plan without a card, and Pro is $29 a month.\n\nTell us if you have any questions.',
}
const input = 'w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm bg-white'

export function BrandEmails() {
  const queryClient = useQueryClient()
  const { data } = useQuery<Brand>({ queryKey: ['brand'], queryFn: getBrand })
  const [form, setForm] = useState<Brand | null>(null)
  const [sample, setSample] = useState<'cold' | 'reply'>('cold')
  useEffect(() => { if (data) setForm((current) => current ?? data) }, [data])
  const save = useMutation({ mutationFn: () => saveBrand(form), onSuccess: () => queryClient.invalidateQueries({ queryKey: ['brand'] }) })

  if (!form) return <div className="p-6 text-gray-400">Loading...</div>
  const set = (key: string, value: string) => setForm({ ...form, [key]: value })

  return (
    <div className="p-6 space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Brand &amp; Emails</h1>
        <p className="text-sm text-gray-500 mt-1">How your emails look, and what the AI may say about your product.</p>
      </div>
      <div className="grid lg:grid-cols-2 gap-6 items-start">
        <form className="bg-white rounded-lg border border-gray-200 p-4 space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
          {FIELDS.map(([key, label]) => (
            <label key={key} className="block text-xs font-medium text-gray-500 uppercase">
              {label}
              <input className={`${input} mt-1 normal-case`} value={form[key] ?? ''} onChange={(e) => set(key, e.target.value)} />
            </label>
          ))}
          <label className="block text-xs font-medium text-gray-500 uppercase">
            Brand color
            <input type="color" className="block mt-1 h-9 w-20 border border-gray-300 rounded" value={form.brandColor} onChange={(e) => set('brandColor', e.target.value)} />
          </label>
          <label className="block text-xs font-medium text-gray-500 uppercase">
            First email and follow-ups look like
            <select className={`${input} mt-1 normal-case`} value={form.coldStyle} onChange={(e) => set('coldStyle', e.target.value)}>
              <option value="plain">Plain personal email (better inbox delivery)</option>
              <option value="branded">Branded template with button</option>
            </select>
          </label>
          <label className="block text-xs font-medium text-gray-500 uppercase">
            Product facts for the AI (plans, prices, features, common answers)
            <textarea className={`${input} mt-1 normal-case`} rows={9} value={form.knowledge} onChange={(e) => set('knowledge', e.target.value)} />
          </label>
          <div className="flex items-center gap-3">
            <button type="submit" className="bg-green-600 text-white px-4 py-1.5 rounded-lg text-sm font-medium disabled:opacity-40" disabled={save.isPending}>Save</button>
            {save.isSuccess && <span className="text-sm text-gray-500">Saved</span>}
            {save.isError && <span className="text-sm text-red-600">{errorText(save.error)} Links must start with https://</span>}
          </div>
        </form>

        <div className="space-y-3">
          <div className="flex gap-2">
            {(['cold', 'reply'] as const).map((k) => (
              <button key={k} onClick={() => setSample(k)} className={`px-3 py-1 rounded-full text-xs font-medium ${sample === k ? 'bg-brand-500 text-white' : 'bg-gray-100 text-gray-600'}`}>
                {k === 'cold' ? 'First email' : 'Reply to interested lead'}
              </button>
            ))}
          </div>
          <EmailPreview
            draft={{
              subject: sample === 'cold' ? 'A quick question for Acme' : 'Re: your question',
              body: SAMPLE[sample],
              style: sample === 'reply' ? 'branded' : (form.coldStyle as 'plain' | 'branded'),
              kind: sample,
              intent: sample === 'reply' ? 'PRICE_QUERY' : undefined,
              brand: form,
            }}
          />
        </div>
      </div>
    </div>
  )
}
