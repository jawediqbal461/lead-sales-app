import React from 'react'

type Variant = 'green' | 'yellow' | 'red' | 'blue' | 'gray' | 'purple' | 'orange'

const variantClasses: Record<Variant, string> = {
  green: 'bg-green-100 text-green-800',
  yellow: 'bg-yellow-100 text-yellow-800',
  red: 'bg-red-100 text-red-800',
  blue: 'bg-blue-100 text-blue-800',
  gray: 'bg-gray-100 text-gray-700',
  purple: 'bg-purple-100 text-purple-800',
  orange: 'bg-orange-100 text-orange-800',
}

interface BadgeProps {
  label: string
  variant: Variant
}

export function Badge({ label, variant }: BadgeProps) {
  return (
    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${variantClasses[variant]}`}>
      {label}
    </span>
  )
}

export function EmailStatusBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; variant: Variant }> = {
    VALID: { label: 'Valid', variant: 'green' },
    RISKY: { label: 'Risky', variant: 'yellow' },
    INVALID: { label: 'Invalid', variant: 'red' },
    PENDING: { label: 'Pending', variant: 'gray' },
  }
  const { label, variant } = map[status] ?? { label: status, variant: 'gray' }
  return <Badge label={label} variant={variant} />
}

export function FunnelStageBadge({ stage }: { stage: string }) {
  const map: Record<string, { label: string; variant: Variant }> = {
    NEW: { label: 'New', variant: 'gray' },
    VERIFIED: { label: 'Verified', variant: 'blue' },
    LEAD_APPROVED: { label: 'Lead Approved', variant: 'blue' },
    COPY_APPROVED: { label: 'Copy Approved', variant: 'purple' },
    QUEUED: { label: 'Queued', variant: 'purple' },
    CONTACTED: { label: 'Contacted', variant: 'orange' },
    REPLIED: { label: 'Replied', variant: 'yellow' },
    BOOKED: { label: 'Booked', variant: 'green' },
    CONVERTED: { label: 'Converted', variant: 'green' },
    UNSUBSCRIBED: { label: 'Unsubscribed', variant: 'red' },
  }
  const { label, variant } = map[stage] ?? { label: stage, variant: 'gray' }
  return <Badge label={label} variant={variant} />
}

export function IntentBadge({ intent }: { intent: string }) {
  const map: Record<string, { label: string; variant: Variant }> = {
    INTERESTED: { label: '🔥 Interested', variant: 'green' },
    OBJECTION: { label: '🤔 Objection', variant: 'yellow' },
    PRICE_QUERY: { label: '💰 Price Query', variant: 'blue' },
    NOT_INTERESTED: { label: '❌ Not Interested', variant: 'red' },
    OOO: { label: '🏖 OOO', variant: 'gray' },
    OTHER: { label: '📧 Other', variant: 'gray' },
  }
  const { label, variant } = map[intent] ?? { label: intent, variant: 'gray' }
  return <Badge label={label} variant={variant} />
}
