import React, { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { importLeads } from '../api/client'
import { downloadCsv, parseCsv } from '../lib/csv'
import { X } from 'lucide-react'

const COLUMNS = ['name', 'email', 'website', 'phone', 'instagram', 'facebook', 'type', 'notes'] as const
type Row = Partial<Record<(typeof COLUMNS)[number], string>>

const ALIASES: Record<string, (typeof COLUMNS)[number]> = {
  'business name': 'name', business: 'name', company: 'name', 'e-mail': 'email', 'email address': 'email', url: 'website', youtube: 'website', note: 'notes',
}
const input = 'w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm bg-white'

function toRows(text: string): Row[] {
  const [header, ...lines] = parseCsv(text)
  if (!header) return []
  const keys = header.map((h) => { const k = h.trim().toLowerCase(); return ALIASES[k] ?? COLUMNS.find((c) => c === k) })
  return lines
    .map((line) => Object.fromEntries(keys.map((k, i) => [k, line[i]?.trim()]).filter(([k, v]) => k && v)) as Row)
    .filter((row) => Object.keys(row).length && !row.name?.startsWith('EXAMPLE'))
}

const template = () =>
  downloadCsv('leads-template.csv', [
    [...COLUMNS],
    ['EXAMPLE - delete this row', 'hello@company.com', 'company.com', '+92 300 0000000', '@company', 'company', 'seo_agency', 'Met at an event'],
  ])

export function AddLeads({ campaigns, initial, onClose }: { campaigns: { id: string; name: string }[]; initial: string; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [campaignId, setCampaignId] = useState(initial || campaigns[0]?.id || '')
  const [form, setForm] = useState<Row>({})
  const [rows, setRows] = useState<Row[]>([])
  const [message, setMessage] = useState('')
  const [problems, setProblems] = useState<string[]>([])

  const save = useMutation({
    mutationFn: (leads: Row[]) => importLeads(campaignId, leads),
    onSuccess: (r: { added: number; skipped: number; problems: string[] }) => {
      setMessage(`${r.added} added${r.skipped ? `, ${r.skipped} skipped` : ''}.`)
      setProblems(r.problems)
      if (r.added) { setForm({}); setRows([]) }
      queryClient.invalidateQueries({ queryKey: ['leads'] })
      queryClient.invalidateQueries({ queryKey: ['campaigns'] })
    },
    onError: () => setMessage('Could not add the leads. Check the fields and try again.'),
  })

  const readFile = async (file: File | undefined) => {
    if (!file) return
    const parsed = toRows(await file.text())
    setRows(parsed.slice(0, 2000))
    setProblems([])
    setMessage(parsed.length ? `${parsed.length} leads found in the file.` : 'No leads found. The first line must be the column names from the template.')
  }

  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-md bg-white border-l border-gray-200 shadow-xl overflow-y-auto p-5 space-y-4 z-30">
      <div className="flex justify-between">
        <h2 className="text-lg font-bold text-gray-900">Add your own leads</h2>
        <button onClick={onClose} aria-label="Close"><X size={18} /></button>
      </div>
      {campaigns.length === 0 ? (
        <p className="text-sm text-gray-600">Create a list first under Campaigns &amp; Offers.</p>
      ) : (
        <>
          <label className="block text-xs font-medium text-gray-500 uppercase">
            Add to
            <select className={`${input} mt-1 normal-case`} value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
              {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>

          <div className="border border-gray-200 rounded-lg p-3 space-y-2">
            <div className="text-sm font-semibold text-gray-800">Upload a list</div>
            <button className="text-sm text-brand-500 hover:underline" onClick={template}>1. Download the template</button>
            <p className="text-xs text-gray-500">Fill it in Excel or Google Sheets and save as CSV. Each row needs an email, website, Instagram or Facebook.</p>
            <input type="file" accept=".csv,text/csv" className="text-sm" onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = '' }} />
            {rows.length > 0 && (
              <button className="bg-green-600 text-white px-4 py-1.5 rounded-lg text-sm font-medium disabled:opacity-40" disabled={save.isPending} onClick={() => save.mutate(rows)}>
                {save.isPending ? 'Adding...' : `Add ${rows.length} leads`}
              </button>
            )}
          </div>

          <form className="border border-gray-200 rounded-lg p-3 space-y-2" onSubmit={(e) => { e.preventDefault(); save.mutate([form]) }}>
            <div className="text-sm font-semibold text-gray-800">Or add one lead</div>
            {COLUMNS.map((column) => (
              <input key={column} className={input} placeholder={column[0].toUpperCase() + column.slice(1)} aria-label={column} value={form[column] ?? ''} onChange={(e) => setForm((f) => ({ ...f, [column]: e.target.value }))} />
            ))}
            <button type="submit" className="bg-green-600 text-white px-4 py-1.5 rounded-lg text-sm font-medium disabled:opacity-40" disabled={save.isPending || !(form.email || form.website || form.instagram || form.facebook)}>
              Add lead
            </button>
          </form>
        </>
      )}
      {message && <p className="text-sm text-gray-700">{message}</p>}
      {problems.map((p) => <p key={p} className="text-xs text-red-600">{p}</p>)}
    </div>
  )
}
