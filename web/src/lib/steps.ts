export const STEPS = [
  { key: 'leads', path: '/leads', label: 'Leads', stages: ['NEW', 'VERIFIED'], help: 'Check each lead, then approve the good ones.' },
  { key: 'review', path: '/review', label: 'Email Review', stages: ['LEAD_APPROVED', 'COPY_APPROVED'], help: 'Read the emails AI wrote, then send.' },
  { key: 'followup', path: '/followup', label: 'Follow-up', stages: ['QUEUED', 'CONTACTED'], help: 'Emailed and waiting for an answer.' },
  { key: 'replied', path: '/replied', label: 'Replied', stages: ['REPLIED'], help: 'They answered. Get a call booked.' },
  { key: 'booked', path: '/booked', label: 'Booked', stages: ['BOOKED'], help: 'Call or demo scheduled.' },
  { key: 'converted', path: '/converted', label: 'Converted', stages: ['CONVERTED'], help: 'Customers.' },
  { key: 'closed', path: '/closed', label: 'Not interested', stages: ['UNSUBSCRIBED'], help: 'Will not be emailed again.' },
] as const

export type StepKey = (typeof STEPS)[number]['key']
