import { prisma } from '../lib/prisma'
import { sendQueue } from '../workers/queues'
import { config } from '../config'
import { CampaignStatus, ConversionSource, ConversionStatus, FunnelStage, SequenceStatus } from '@prisma/client'

export class PipelineError extends Error {
  readonly statusCode = 400
}

const DAY = 24 * 60 * 60 * 1000

/** Queues the three emails for each ready lead, never more than the inboxes can send today. */
export async function sendToLeads(ids: string[]): Promise<number> {
  const inboxes = await prisma.inbox.findMany({ where: { isWarmupDone: true, healthScore: { gt: 50 } } })
  if (inboxes.length === 0) throw new PipelineError('Add an active sending inbox first (Inbox Health).')

  const waiting = await prisma.lead.count({ where: { funnelStage: FunnelStage.QUEUED } })
  const room = inboxes.reduce((n, i) => n + Math.max(0, i.dailyCap - i.sentToday), 0) - waiting
  if (room <= 0) throw new PipelineError('Today\'s sending limit is used up. Try again tomorrow.')

  const leads = await prisma.lead.findMany({
    where: { id: { in: ids }, funnelStage: FunnelStage.COPY_APPROVED, email: { not: null } },
    include: { sequences: { where: { status: { in: [SequenceStatus.DRAFT, SequenceStatus.APPROVED] } } } },
  })
  const ready = leads.filter((l) => l.sequences.some((s) => s.stepNumber === 1)).slice(0, room)

  const gap = (): number =>
    Math.floor(Math.random() * (config.sendJitterMaxMs - config.sendJitterMinMs + 1)) + config.sendJitterMinMs
  const followUpAfter: Record<number, number> = { 1: 0, 2: config.step2DelayDays * DAY, 3: config.step3DelayDays * DAY }

  let start = 0
  for (const lead of ready) {
    start += gap() // each lead starts after the previous one, so mail never leaves in a burst
    await prisma.emailSequence.updateMany({
      where: { id: { in: lead.sequences.map((s) => s.id) } },
      data: { status: SequenceStatus.APPROVED },
    })
    await prisma.lead.update({ where: { id: lead.id }, data: { funnelStage: FunnelStage.QUEUED } })
    for (const s of lead.sequences) {
      await sendQueue.add('send', { sequenceId: s.id }, { delay: start + (followUpAfter[s.stepNumber] ?? 0) })
    }
  }

  const campaignIds = [...new Set(ready.map((l) => l.campaignId))]
  await prisma.campaign.updateMany({ where: { id: { in: campaignIds } }, data: { status: CampaignStatus.ACTIVE } })
  return ready.length
}

export const MOVES = {
  replied: FunnelStage.REPLIED,
  booked: FunnelStage.BOOKED,
  converted: FunnelStage.CONVERTED,
  closed: FunnelStage.UNSUBSCRIBED,
} as const

/** Records an outcome by hand. Any emails still scheduled for the lead are cancelled. */
export async function moveLeads(ids: string[], move: keyof typeof MOVES): Promise<number> {
  const stage = MOVES[move]
  const leads = await prisma.lead.findMany({
    where: { id: { in: ids }, funnelStage: { not: stage } },
    select: { id: true },
  })
  const moving = leads.map((l) => l.id)

  await prisma.emailSequence.updateMany({
    where: { leadId: { in: moving }, status: { in: [SequenceStatus.DRAFT, SequenceStatus.APPROVED, SequenceStatus.QUEUED] } },
    data: { status: SequenceStatus.CANCELLED },
  })
  await prisma.lead.updateMany({ where: { id: { in: moving } }, data: { funnelStage: stage } })
  if (move === 'converted') {
    await prisma.conversion.createMany({
      data: moving.map((leadId) => ({ leadId, source: ConversionSource.MANUAL, status: ConversionStatus.WON })),
    })
  }
  return moving.length
}
