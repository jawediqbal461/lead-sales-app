import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { logger } from '../lib/logger'
import { scrapeQueue, aiCopyQueue, sendQueue } from '../workers/queues'
import { CampaignStatus, EmailStatus, FunnelStage, SequenceStatus } from '@prisma/client'
import { config } from '../config'

const CreateCampaignSchema = z.object({
  name: z.string().min(1),
  niche: z.string().min(1),
  location: z.string().min(1),
  offerPrompt: z.string().min(10),
  dailyLimit: z.number().int().min(1).max(100).default(20),
})

const ApproveLeadsSchema = z.object({
  approveAll: z.boolean().optional(),
  approvedLeadIds: z.array(z.string()).optional(),
  rejectLeadIds: z.array(z.string()).optional(),
})

export async function campaignRoutes(app: FastifyInstance): Promise<void> {
  // List all campaigns
  app.get('/api/campaigns', async () => {
    const campaigns = await prisma.campaign.findMany({
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { leads: true } } },
    })
    return campaigns
  })

  // Create campaign and trigger scrape
  app.post('/api/campaigns', async (req, reply) => {
    const body = CreateCampaignSchema.parse(req.body)
    const campaign = await prisma.campaign.create({ data: body })

    await scrapeQueue.add('scrape', { campaignId: campaign.id }, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 10000 },
    })

    logger.info({ campaignId: campaign.id }, 'Campaign created, scrape queued')
    return reply.code(201).send(campaign)
  })

  // Get campaign with stats
  app.get<{ Params: { id: string } }>('/api/campaigns/:id', async (req, reply) => {
    const { id } = req.params
    const campaign = await prisma.campaign.findUnique({
      where: { id },
      include: {
        leads: {
          select: {
            funnelStage: true,
            emailStatus: true,
          },
        },
      },
    })
    if (!campaign) return reply.code(404).send({ error: 'Campaign not found' })

    const stats = {
      total: campaign.leads.length,
      verified: campaign.leads.filter((l) => l.funnelStage !== FunnelStage.NEW).length,
      valid: campaign.leads.filter((l) => l.emailStatus === EmailStatus.VALID).length,
      contacted: campaign.leads.filter((l) => [FunnelStage.CONTACTED, FunnelStage.REPLIED, FunnelStage.BOOKED, FunnelStage.CONVERTED].includes(l.funnelStage)).length,
      replied: campaign.leads.filter((l) => [FunnelStage.REPLIED, FunnelStage.BOOKED, FunnelStage.CONVERTED].includes(l.funnelStage)).length,
      converted: campaign.leads.filter((l) => l.funnelStage === FunnelStage.CONVERTED).length,
    }

    return { ...campaign, stats }
  })

  // Get leads for Gate #1 review
  app.get<{ Params: { id: string }; Querystring: { sample?: string } }>(
    '/api/campaigns/:id/leads',
    async (req, reply) => {
      const { id } = req.params
      const sample = parseInt(req.query.sample ?? '0', 10)

      const leads = await prisma.lead.findMany({
        where: { campaignId: id },
        take: sample > 0 ? sample : undefined,
        orderBy: { createdAt: 'asc' },
      })
      return leads
    }
  )

  // Gate #1: Approve leads and trigger AI copy generation
  app.post<{ Params: { id: string } }>('/api/campaigns/:id/approve-leads', async (req, reply) => {
    const { id } = req.params
    const body = ApproveLeadsSchema.parse(req.body)

    const campaign = await prisma.campaign.findUnique({ where: { id } })
    if (!campaign) return reply.code(404).send({ error: 'Campaign not found' })

    if (body.rejectLeadIds?.length) {
      await prisma.lead.deleteMany({
        where: { id: { in: body.rejectLeadIds }, campaignId: id },
      })
    }

    if (body.approveAll) {
      await prisma.lead.updateMany({
        where: {
          campaignId: id,
          emailStatus: { in: [EmailStatus.VALID, EmailStatus.RISKY] },
        },
        data: { funnelStage: FunnelStage.LEAD_APPROVED },
      })
    } else if (body.approvedLeadIds?.length) {
      await prisma.lead.updateMany({
        where: { id: { in: body.approvedLeadIds }, campaignId: id },
        data: { funnelStage: FunnelStage.LEAD_APPROVED },
      })
    }

    // Queue AI copy generation
    await aiCopyQueue.add('ai-copy', { campaignId: id }, { attempts: 3 })

    logger.info({ campaignId: id }, 'Gate #1 passed — AI copy queued')
    return { success: true, message: 'Leads approved. AI sequences are being generated.' }
  })

  // Gate #2: Approve copy and launch campaign
  app.post<{ Params: { id: string } }>('/api/campaigns/:id/launch', async (req, reply) => {
    const { id } = req.params

    const campaign = await prisma.campaign.findUnique({ where: { id } })
    if (!campaign) return reply.code(404).send({ error: 'Campaign not found' })

    // Approve all DRAFT sequences
    await prisma.emailSequence.updateMany({
      where: {
        lead: { campaignId: id },
        status: SequenceStatus.DRAFT,
      },
      data: { status: SequenceStatus.APPROVED },
    })

    // Schedule Step 1 immediately for each approved lead
    const leads = await prisma.lead.findMany({
      where: { campaignId: id, funnelStage: FunnelStage.COPY_APPROVED },
      include: {
        sequences: {
          where: { stepNumber: 1, status: SequenceStatus.APPROVED },
        },
      },
    })

    let queued = 0
    const dailyLimit = campaign.dailyLimit
    for (const lead of leads.slice(0, dailyLimit)) {
      const step1 = lead.sequences.find((s) => s.stepNumber === 1)
      if (!step1) continue

      const step2DelayMs = config.step2DelayDays * 24 * 60 * 60 * 1000
      const step3DelayMs = config.step3DelayDays * 24 * 60 * 60 * 1000

      await sendQueue.add('send', { sequenceId: step1.id }, { delay: 0 })

      // Schedule step 2 and 3
      const step2 = lead.sequences.find((s) => s.stepNumber === 2)
      const step3 = lead.sequences.find((s) => s.stepNumber === 3)

      if (step2) await sendQueue.add('send', { sequenceId: step2.id }, { delay: step2DelayMs })
      if (step3) await sendQueue.add('send', { sequenceId: step3.id }, { delay: step3DelayMs })

      await prisma.lead.update({
        where: { id: lead.id },
        data: { funnelStage: FunnelStage.QUEUED },
      })

      queued++
    }

    await prisma.campaign.update({
      where: { id },
      data: { status: CampaignStatus.ACTIVE },
    })

    logger.info({ campaignId: id, queued }, 'Gate #2 passed — campaign launched')
    return { success: true, message: `Campaign launched. ${queued} leads queued for outreach.` }
  })

  // Update campaign (pause/resume)
  app.patch<{ Params: { id: string } }>('/api/campaigns/:id', async (req, reply) => {
    const { id } = req.params
    const { status } = req.body as { status?: CampaignStatus }

    const campaign = await prisma.campaign.update({
      where: { id },
      data: { status },
    })
    return campaign
  })
}
