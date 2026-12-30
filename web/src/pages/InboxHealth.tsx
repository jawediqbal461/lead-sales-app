import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getInboxes, createInbox, updateInbox, deleteInbox, resetDailyCounters } from '../api/client'
import { Mail, Plus, Trash2, RefreshCw, AlertTriangle } from 'lucide-react'

interface Inbox {
  id: string
  domain: string
  email: string
  smtpHost: string
  smtpPort: number
  imapHost: string
  imapPort: number
  dailyCap: number
  sentToday: number
  healthScore: number
  isWarmupDone: boolean
  lastError: string | null
}

const PRESETS: Record<string, { smtpHost: string; smtpPort: number; imapHost: string; imapPort: number }> = {
  Custom: { smtpHost: '', smtpPort: 587, imapHost: '', imapPort: 993 },
  Gmail: { smtpHost: 'smtp.gmail.com', smtpPort: 587, imapHost: 'imap.gmail.com', imapPort: 993 },
  'Outlook / Microsoft 365': { smtpHost: 'smtp.office365.com', smtpPort: 587, imapHost: 'outlook.office365.com', imapPort: 993 },
  Zoho: { smtpHost: 'smtp.zoho.com', smtpPort: 587, imapHost: 'imap.zoho.com', imapPort: 993 },
  'cPanel / Hestia': { smtpHost: '', smtpPort: 587, imapHost: '', imapPort: 993 },
}

const emptyForm = {
  email: '',
  domain: '',
  password: '',
  smtpHost: '',
  smtpPort: 587,
  imapHost: '',
  imapPort: 993,
  dailyCap: 30,
  isWarmupDone: true,
}

function HealthBar({ score }: { score: number }) {
  const color = score >= 80 ? 'bg-green-500' : score >= 50 ? 'bg-yellow-500' : 'bg-red-500'
  return (
    <div className="flex items-center gap-2">
      <div className="w-24 h-2 bg-gray-200 rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${score}%` }} />
      </div>
      <span className="text-xs font-medium text-gray-700">{score}</span>
    </div>
  )
}

export function InboxHealth() {
  const queryClient = useQueryClient()
  const [showAdd, setShowAdd] = useState(false)
  const [preset, setPreset] = useState('Custom')
  const [error, setError] = useState('')
  const [form, setForm] = useState(emptyForm)

  const applyPreset = (name: string) => {
    setPreset(name)
    const p = PRESETS[name]
    if (p) setForm((f) => ({ ...f, ...p }))
  }

  const { data: inboxes = [], isLoading } = useQuery({
    queryKey: ['inboxes'],
    queryFn: getInboxes,
    refetchInterval: 30000,
  })

  const createMutation = useMutation({
    mutationFn: createInbox,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['inboxes'] })
      setShowAdd(false)
      setError('')
      setForm(emptyForm)
    },
    onError: (err: { response?: { data?: { error?: string } } }) =>
      setError(err.response?.data?.error ?? 'Could not save the inbox. Check the details and try again.'),
  })

  const toggleMutation = useMutation({
    mutationFn: ({ id, isWarmupDone }: { id: string; isWarmupDone: boolean }) => updateInbox(id, { isWarmupDone }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['inboxes'] }),
  })

  const deleteMutation = useMutation({
    mutationFn: deleteInbox,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['inboxes'] }),
  })

  const resetMutation = useMutation({
    mutationFn: resetDailyCounters,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['inboxes'] }),
  })

  const totalCapacity = inboxes.reduce((s: number, i: Inbox) => s + i.dailyCap, 0)
  const totalSent = inboxes.reduce((s: number, i: Inbox) => s + i.sentToday, 0)
  const healthyCount = inboxes.filter((i: Inbox) => i.healthScore >= 80).length

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    // Backend derives nothing — domain must be sent and defaults to the email's host
    const domain = form.domain.trim() || form.email.split('@')[1] || ''
    createMutation.mutate({ ...form, domain })
  }

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Inbox Health</h1>
          <p className="text-gray-500 text-sm mt-1">Monitor sending inboxes and SMTP credentials.</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => resetMutation.mutate()}
            disabled={resetMutation.isPending}
            className="flex items-center gap-1 border border-gray-300 text-gray-600 px-3 py-2 rounded-lg text-sm hover:bg-gray-50"
          >
            <RefreshCw size={14} /> Reset Daily
          </button>
          <button
            onClick={() => setShowAdd(!showAdd)}
            className="flex items-center gap-2 bg-brand-500 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-brand-600"
          >
            <Plus size={14} /> Add Inbox
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4">
        <div className="bg-white rounded-lg border border-gray-200 p-4">
          <div className="text-xs text-gray-500 uppercase font-medium">Total Capacity</div>
          <div className="text-2xl font-bold text-gray-900 mt-1">{totalCapacity} <span className="text-sm font-normal text-gray-400">/ day</span></div>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-4">
          <div className="text-xs text-gray-500 uppercase font-medium">Sent Today</div>
          <div className="text-2xl font-bold text-gray-900 mt-1">{totalSent}</div>
        </div>
        <div className="bg-white rounded-lg border border-gray-200 p-4">
          <div className="text-xs text-gray-500 uppercase font-medium">Healthy Inboxes</div>
          <div className="text-2xl font-bold text-gray-900 mt-1">
            <span className={healthyCount === inboxes.length ? 'text-green-600' : 'text-yellow-600'}>{healthyCount}</span>
            <span className="text-sm font-normal text-gray-400"> / {inboxes.length}</span>
          </div>
        </div>
      </div>

      {/* Add Inbox Form */}
      {showAdd && (
        <div className="bg-white rounded-lg border border-gray-200 p-5">
          <h3 className="font-semibold text-gray-800 mb-4">Add SMTP Inbox</h3>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div>
              <label className="text-xs font-medium text-gray-500 uppercase">Provider</label>
              <select
                value={preset}
                onChange={(e) => applyPreset(e.target.value)}
                className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm bg-white"
              >
                {Object.keys(PRESETS).map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
              <p className="text-xs text-gray-400 mt-1">Picks the usual host and port — you can still edit them below.</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">Email Address</label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  placeholder="info@yourdomain.com"
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">Domain</label>
                <input
                  value={form.domain}
                  onChange={(e) => setForm((f) => ({ ...f, domain: e.target.value }))}
                  placeholder={form.email.split('@')[1] || 'yourdomain.com'}
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">Password</label>
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                  placeholder="Mailbox or app password"
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">Daily Cap</label>
                <input
                  type="number"
                  value={form.dailyCap}
                  onChange={(e) => setForm((f) => ({ ...f, dailyCap: parseInt(e.target.value) || 1 }))}
                  min={1}
                  max={200}
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">SMTP Host</label>
                <input
                  required
                  value={form.smtpHost}
                  onChange={(e) => setForm((f) => ({ ...f, smtpHost: e.target.value }))}
                  placeholder="smtp.yourdomain.com"
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">SMTP Port</label>
                <input
                  type="number"
                  value={form.smtpPort}
                  onChange={(e) => setForm((f) => ({ ...f, smtpPort: parseInt(e.target.value) || 587 }))}
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">IMAP Host</label>
                <input
                  required
                  value={form.imapHost}
                  onChange={(e) => setForm((f) => ({ ...f, imapHost: e.target.value }))}
                  placeholder="imap.yourdomain.com"
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">IMAP Port</label>
                <input
                  type="number"
                  value={form.imapPort}
                  onChange={(e) => setForm((f) => ({ ...f, imapPort: parseInt(e.target.value) || 993 }))}
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="isWarmupDone"
                checked={form.isWarmupDone}
                onChange={(e) => setForm((f) => ({ ...f, isWarmupDone: e.target.checked }))}
                className="rounded"
              />
              <label htmlFor="isWarmupDone" className="text-sm text-gray-700">
                Active — use this inbox for sending and reply polling
              </label>
            </div>

            {error && (
              <div className="flex items-start gap-2 text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2">
                <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {error}
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="submit"
                disabled={createMutation.isPending}
                className="bg-brand-500 text-white px-4 py-1.5 rounded text-sm font-medium hover:bg-brand-600 disabled:opacity-50"
              >
                {createMutation.isPending ? 'Saving...' : 'Save Inbox'}
              </button>
              <button type="button" onClick={() => { setShowAdd(false); setError('') }} className="border border-gray-300 px-4 py-1.5 rounded text-sm text-gray-600">
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inbox List */}
      {isLoading ? (
        <div className="text-center text-gray-400 p-8">Loading inboxes...</div>
      ) : inboxes.length === 0 ? (
        <div className="bg-white rounded-lg border border-gray-200 p-12 text-center">
          <Mail size={32} className="mx-auto text-gray-300 mb-3" />
          <div className="text-gray-500 text-sm">No inboxes configured. Add one to start sending.</div>
        </div>
      ) : (
        <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-400 uppercase border-b border-gray-100 bg-gray-50">
                <th className="px-4 py-3 text-left">Email</th>
                <th className="px-4 py-3 text-left">SMTP</th>
                <th className="px-4 py-3 text-left">Health</th>
                <th className="px-4 py-3 text-left">Sent Today</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-left"></th>
              </tr>
            </thead>
            <tbody>
              {inboxes.map((inbox: Inbox) => (
                <tr key={inbox.id} className="border-b border-gray-50 hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900">{inbox.email}</div>
                    <div className="text-xs text-gray-400">{inbox.domain}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">
                    <div>{inbox.smtpHost}:{inbox.smtpPort}</div>
                    <div className="text-gray-400">{inbox.imapHost}:{inbox.imapPort}</div>
                  </td>
                  <td className="px-4 py-3">
                    <HealthBar score={inbox.healthScore} />
                    {inbox.lastError && (
                      <div className="flex items-center gap-1 text-xs text-red-500 mt-1">
                        <AlertTriangle size={10} /> {inbox.lastError.slice(0, 40)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-gray-900">{inbox.sentToday} / {inbox.dailyCap}</div>
                    <div className="w-20 h-1 bg-gray-200 rounded-full mt-1">
                      <div
                        className="h-full bg-brand-500 rounded-full"
                        style={{ width: `${Math.min(100, (inbox.sentToday / inbox.dailyCap) * 100)}%` }}
                      />
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => toggleMutation.mutate({ id: inbox.id, isWarmupDone: !inbox.isWarmupDone })}
                      disabled={toggleMutation.isPending}
                      className={`text-xs font-medium px-2 py-0.5 rounded-full disabled:opacity-50 ${
                        inbox.isWarmupDone ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'
                      }`}
                    >
                      {inbox.isWarmupDone ? 'Active' : 'Paused'}
                    </button>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => deleteMutation.mutate(inbox.id)}
                      disabled={deleteMutation.isPending}
                      className="text-red-400 hover:text-red-600 disabled:opacity-50"
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
