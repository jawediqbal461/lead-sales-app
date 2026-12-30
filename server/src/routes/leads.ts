import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { geminiService } from '../services/gemini'
import { FunnelStage, EmailStatus } from '@prisma/client'
import { aiCopyQueue } from '../workers/queues'
import { sendToLeads, moveLeads } from '../services/pipeline'
import { typeOf } from '../services/campaignTypes'
import { importLeads, ImportSchema } from '../services/importLeads'

const UpdateLeadSchema = z.object({
  funnelStage: z.nativeEnum(FunnelStage).optional(),
  email: z.string().email().optional(),
  dmSentAt: z.coerce.date().nullable().optional(),
})

const BulkSchema = z.object({
  ids: z.array(z.string()).min(1).max(2000),
  action: z.enum(['approve', 'delete', 'send', 'replied', 'booked', 'converted', 'closed']),
})

export async function leadRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { campaignId?: string; stage?: string } }>('/api/leads', async (req) => {
    const { campaignId, stage } = req.query
    return prisma.lead.findMany({
      where: {
        campaignId: campaignId ?? undefined,
        funnelStage: stage ? (stage as FunnelStage) : undefined,
      },
      include: { sequences: { orderBy: { stepNumber: 'asc' } }, campaign: { select: { name: true, campaignType: true } } },
      orderBy: [{ fitScore: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: 2000,
    })
  })

  // Leads the user already has, typed in or uploaded
  app.post('/api/leads/import', { bodyLimit: 3 * 1024 * 1024 }, async (req, reply) => {
    const result = await importLeads(ImportSchema.parse(req.body))
    if (!result) return reply.code(404).send({ error: 'Campaign not found' })
    return result
  })

  app.post('/api/leads/bulk', async (req) => {
    const { ids, action } = BulkSchema.parse(req.body)
    if (action === 'delete') {
      const { count } = await prisma.lead.deleteMany({ where: { id: { in: ids } } })
      return { done: count, skipped: ids.length - count }
    }

    if (action !== 'approve') {
      const done = action === 'send' ? await sendToLeads(ids) : await moveLeads(ids, action)
      return { done, skipped: ids.length - done }
    }

    // Only leads with a usable address that have not entered the send pipeline
    const where = {
      id: { in: ids },
      funnelStage: { in: [FunnelStage.NEW, FunnelStage.VERIFIED] },
      emailStatus: { in: [EmailStatus.VALID, EmailStatus.RISKY] },
    }
    const campaigns = await prisma.lead.findMany({ where, select: { campaignId: true }, distinct: ['campaignId'] })
    const { count } = await prisma.lead.updateMany({ where, data: { funnelStage: FunnelStage.LEAD_APPROVED } })
    for (const { campaignId } of campaigns) await aiCopyQueue.add('ai-copy', { campaignId })
    return { done: count, skipped: ids.length - count }
  })

  app.get('/api/stats', async () => {
    const count = (where: object) => prisma.lead.count({ where })
    const after = (...stages: FunnelStage[]) => ({ funnelStage: { in: stages } })
    const { CONTACTED, REPLIED, BOOKED, CONVERTED, LEAD_APPROVED, COPY_APPROVED, QUEUED } = FunnelStage
    const [total, withEmail, goodFit, approved, contacted, replied, positive, booked, converted, inboxes] = await Promise.all([
      count({}),
      count({ emailStatus: { in: [EmailStatus.VALID, EmailStatus.RISKY] } }),
      count({ fitScore: { gte: 60 } }),
      count(after(LEAD_APPROVED, COPY_APPROVED, QUEUED, CONTACTED, REPLIED, BOOKED, CONVERTED)),
      count(after(CONTACTED, REPLIED, BOOKED, CONVERTED)),
      count(after(REPLIED, BOOKED, CONVERTED)),
      count({ replies: { some: { aiIntent: { in: ['INTERESTED', 'PRICE_QUERY'] } } } }),
      count(after(BOOKED, CONVERTED)),
      count(after(CONVERTED)),
      prisma.inbox.count({ where: { isWarmupDone: true } }),
    ])
    const groups = await prisma.lead.groupBy({ by: ['funnelStage'], _count: true })
    const at = (...stages: FunnelStage[]) => groups.filter((g) => stages.includes(g.funnelStage)).reduce((n, g) => n + g._count, 0)
    const steps = {
      leads: at(FunnelStage.NEW, FunnelStage.VERIFIED),
      review: at(LEAD_APPROVED, COPY_APPROVED),
      followup: at(QUEUED, CONTACTED),
      replied: at(REPLIED),
      booked: at(BOOKED),
      converted: at(CONVERTED),
      closed: at(FunnelStage.UNSUBSCRIBED),
    }

    return { steps, total, withEmail, goodFit, approved, contacted, replied, positive, booked, converted, inboxes }
  })

  app.get<{ Params: { id: string } }>('/api/leads/:id', async (req, reply) => {
    const lead = await prisma.lead.findUnique({
      where: { id: req.params.id },
      include: { sequences: true, replies: true, conversions: true },
    })
    if (!lead) return reply.code(404).send({ error: 'Lead not found' })
    return lead
  })

  // Draft only: the user sends it by hand from their own account
  app.post<{ Params: { id: string } }>('/api/leads/:id/dm-draft', async (req, reply) => {
    const lead = await prisma.lead.findUnique({ where: { id: req.params.id }, include: { campaign: true } })
    if (!lead) return reply.code(404).send({ error: 'Lead not found' })
    const context = `${lead.businessName}\n${lead.website ?? ''}\n${(lead.scrapedContext ?? '').slice(0, 1200)}`
    return geminiService.draftDirectMessage(context, lead.campaign.offerPrompt, typeOf(lead.campaign))
  })

  app.patch<{ Params: { id: string } }>('/api/leads/:id', async (req, reply) => {
    const { id } = req.params
    const data = UpdateLeadSchema.parse(req.body)
    // A first message sent by hand puts the lead into follow-up, the same as a first email
    if (data.dmSentAt) {
      await prisma.lead.updateMany({
        where: { id, funnelStage: { in: [FunnelStage.NEW, FunnelStage.VERIFIED] } },
        data: { funnelStage: FunnelStage.CONTACTED },
      })
    }
    return prisma.lead.update({ where: { id }, data })
  })

  app.delete<{ Params: { id: string } }>('/api/leads/:id', async (req, reply) => {
    await prisma.lead.delete({ where: { id: req.params.id } })
    return reply.code(204).send()
  })
}
