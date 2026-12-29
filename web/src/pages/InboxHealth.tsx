import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getInboxes, createInbox, deleteInbox, resetDailyCounters } from '../api/client'
import { Mail, Plus, Trash2, RefreshCw, Shield, AlertTriangle } from 'lucide-react'

interface Inbox {
  id: string
  smtpHost: string
  smtpPort: number
  fromEmail: string
  fromName: string
  dailyCap: number
  sentToday: number
  healthScore: number
  isPrimary: boolean
  lastError: string | null
  updatedAt: string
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
  const [form, setForm] = useState({
    smtpHost: '',
    smtpPort: 587,
    smtpUser: '',
    smtpPass: '',
    fromEmail: '',
    fromName: '',
    imapHost: '',
    imapPort: 993,
    dailyCap: 30,
    isPrimary: false,
  })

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
      setForm({ smtpHost: '', smtpPort: 587, smtpUser: '', smtpPass: '', fromEmail: '', fromName: '', imapHost: '', imapPort: 993, dailyCap: 30, isPrimary: false })
    },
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
    createMutation.mutate(form)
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
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">From Email</label>
                <input
                  value={form.fromEmail}
                  onChange={(e) => setForm((f) => ({ ...f, fromEmail: e.target.value }))}
                  placeholder="outreach@yourdomain.com"
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">From Name</label>
                <input
                  value={form.fromName}
                  onChange={(e) => setForm((f) => ({ ...f, fromName: e.target.value }))}
                  placeholder="John from Acme"
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">SMTP Host</label>
                <input
                  value={form.smtpHost}
                  onChange={(e) => setForm((f) => ({ ...f, smtpHost: e.target.value }))}
                  placeholder="smtp.gmail.com"
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">SMTP Port</label>
                <input
                  type="number"
                  value={form.smtpPort}
                  onChange={(e) => setForm((f) => ({ ...f, smtpPort: parseInt(e.target.value) }))}
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">SMTP Username</label>
                <input
                  value={form.smtpUser}
                  onChange={(e) => setForm((f) => ({ ...f, smtpUser: e.target.value }))}
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">SMTP Password</label>
                <input
                  type="password"
                  value={form.smtpPass}
                  onChange={(e) => setForm((f) => ({ ...f, smtpPass: e.target.value }))}
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">IMAP Host</label>
                <input
                  value={form.imapHost}
                  onChange={(e) => setForm((f) => ({ ...f, imapHost: e.target.value }))}
                  placeholder="imap.gmail.com"
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-gray-500 uppercase">Daily Cap</label>
                <input
                  type="number"
                  value={form.dailyCap}
                  onChange={(e) => setForm((f) => ({ ...f, dailyCap: parseInt(e.target.value) }))}
                  min={1}
                  max={200}
                  className="mt-1 w-full border border-gray-300 rounded px-3 py-1.5 text-sm"
                />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="isPrimary"
                checked={form.isPrimary}
                onChange={(e) => setForm((f) => ({ ...f, isPrimary: e.target.checked }))}
                className="rounded"
              />
              <label htmlFor="isPrimary" className="text-sm text-gray-700">Set as primary domain inbox (never send cold emails from this)</label>
            </div>
            <div className="flex gap-2">
              <button
                type="submit"
                disabled={createMutation.isPending}
                className="bg-brand-500 text-white px-4 py-1.5 rounded text-sm font-medium hover:bg-brand-600 disabled:opacity-50"
              >
                {createMutation.isPending ? 'Saving...' : 'Save Inbox'}
              </button>
              <button type="button" onClick={() => setShowAdd(false)} className="border border-gray-300 px-4 py-1.5 rounded text-sm text-gray-600">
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
                <th className="px-4 py-3 text-left">Type</th>
                <th className="px-4 py-3 text-left"></th>
              </tr>
            </thead>
            <tbody>
              {inboxes.map((inbox: Inbox) => (
                <tr key={inbox.id} className="border-b border-gray-50 hover:bg-gray-50">
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900">{inbox.fromEmail}</div>
                    <div className="text-xs text-gray-400">{inbox.fromName}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500">{inbox.smtpHost}:{inbox.smtpPort}</td>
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
                    {inbox.isPrimary ? (
                      <span className="flex items-center gap-1 text-xs text-purple-600 font-medium">
                        <Shield size={12} /> Primary
                      </span>
                    ) : (
                      <span className="text-xs text-gray-400">Outreach</span>
                    )}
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
