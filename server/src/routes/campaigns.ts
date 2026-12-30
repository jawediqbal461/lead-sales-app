import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { logger } from '../lib/logger'
import { scrapeQueue, aiCopyQueue, sendQueue, enrichQueue, queueQualify } from '../workers/queues'
import { CampaignStatus, EmailStatus, FunnelStage, SequenceStatus, GenerationMode } from '@prisma/client'
import { config } from '../config'
import axios from 'axios'
import * as cheerio from 'cheerio'
import { geminiService } from '../services/gemini'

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
      contacted: campaign.leads.filter((l) => (['CONTACTED', 'REPLIED', 'BOOKED', 'CONVERTED'] as string[]).includes(l.funnelStage)).length,
      replied: campaign.leads.filter((l) => (['REPLIED', 'BOOKED', 'CONVERTED'] as string[]).includes(l.funnelStage)).length,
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
        // Copy Preview reads these; without them no campaign can be launched
        include: { sequences: { orderBy: { stepNumber: 'asc' } } },
      })
      return leads
    }
  )

  // Backfill profiles for leads collected before they were being saved
  app.post<{ Params: { id: string } }>('/api/campaigns/:id/find-socials', async (req) => {
    const leads = await prisma.lead.findMany({
      where: { campaignId: req.params.id, website: { not: null }, instagramUrl: null, facebookUrl: null },
      select: { id: true },
    })
    for (const { id } of leads) await enrichQueue.add('enrich', { leadId: id })
    return { queued: leads.length }
  })

  app.post<{ Params: { id: string } }>('/api/campaigns/:id/score-leads', async (req) => {
    const queued = await prisma.lead.count({
      where: { campaignId: req.params.id, fitScore: null, scrapedContext: { not: null } },
    })
    if (queued) await queueQualify(req.params.id, 0)
    return { queued }
  })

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

    const approvable = { in: [FunnelStage.NEW, FunnelStage.VERIFIED] }

    if (body.approveAll) {
      await prisma.lead.updateMany({
        where: {
          campaignId: id,
          emailStatus: { in: [EmailStatus.VALID, EmailStatus.RISKY] },
          funnelStage: approvable,
        },
        data: { funnelStage: FunnelStage.LEAD_APPROVED },
      })
    } else if (body.approvedLeadIds?.length) {
      await prisma.lead.updateMany({
        where: { id: { in: body.approvedLeadIds }, campaignId: id, funnelStage: approvable },
        data: { funnelStage: FunnelStage.LEAD_APPROVED },
      })
    }

    // Queue AI copy generation
    await aiCopyQueue.add('ai-copy', { campaignId: id })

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
          where: { status: SequenceStatus.APPROVED },
        },
      },
    })

    // Spread sends out so a batch doesn't leave the inbox in one burst
    const jitter = (): number =>
      Math.floor(Math.random() * (config.sendJitterMaxMs - config.sendJitterMinMs + 1)) + config.sendJitterMinMs

    let queued = 0
    const dailyLimit = campaign.dailyLimit
    for (const lead of leads.slice(0, dailyLimit)) {
      const step1 = lead.sequences.find((s) => s.stepNumber === 1)
      if (!step1) continue

      const step2DelayMs = config.step2DelayDays * 24 * 60 * 60 * 1000
      const step3DelayMs = config.step3DelayDays * 24 * 60 * 60 * 1000

      await sendQueue.add('send', { sequenceId: step1.id }, { delay: jitter() })

      // Schedule step 2 and 3
      const step2 = lead.sequences.find((s) => s.stepNumber === 2)
      const step3 = lead.sequences.find((s) => s.stepNumber === 3)

      if (step2) await sendQueue.add('send', { sequenceId: step2.id }, { delay: step2DelayMs + jitter() })
      if (step3) await sendQueue.add('send', { sequenceId: step3.id }, { delay: step3DelayMs + jitter() })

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

  // Step 1: Analyze site → return business summary
  app.post('/api/campaigns/analyze-site', async (req, reply) => {
    const { url } = req.body as { url: string }
    if (!url) return reply.code(400).send({ error: 'URL required' })

    const pagesToTry = ['', '/about', '/pricing', '/features']
    let siteText = ''
    for (const path of pagesToTry) {
      try {
        const fullUrl = url.replace(/\/$/, '') + path
        const res = await axios.get(fullUrl, { timeout: 10000, headers: { 'User-Agent': 'Mozilla/5.0' } })
        const $ = cheerio.load(res.data as string)
        $('script, style, nav, footer, header').remove()
        const text = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 2000)
        siteText += `\n\n[${path || '/'}]\n${text}`
        if (siteText.length > 5000) break
      } catch { /* skip */ }
    }
    if (!siteText.trim()) return reply.code(422).send({ error: 'Could not fetch site content.' })

    const analysis = await geminiService.analyzeSite(siteText, url)
    return reply.send({ analysis, siteText })
  })

  // Step 2: Suggest audiences based on analysis + campaign type
  app.post('/api/campaigns/suggest-audiences', async (req, reply) => {
    const { analysis, campaignType } = req.body as { analysis: unknown; campaignType: string }
    if (!analysis || !campaignType) return reply.code(400).send({ error: 'analysis and campaignType required' })
    const segments = await geminiService.suggestAudiences(analysis as Parameters<typeof geminiService.suggestAudiences>[0], campaignType)
    return reply.send({ segments })
  })

  // AI Blueprint: Generate campaign from site URL
  app.post('/api/campaigns/from-site', async (req, reply) => {
    const { url, campaignType, selectedSegments, siteText: cachedSiteText, analysis, location, tone } = req.body as {
      url: string; campaignType?: string; selectedSegments?: import('../services/gemini').AudienceSegment[]
      siteText?: string; analysis?: import('../services/gemini').SiteAnalysis; location?: string; tone?: string
    }
    if (!url) return reply.code(400).send({ error: 'URL required' })

    // Use cached siteText if provided (already crawled in analyze-site step)
    let siteText = cachedSiteText ?? ''
    if (!siteText) {
      const pagesToTry = ['', '/about', '/pricing', '/features']
      for (const path of pagesToTry) {
        try {
          const fullUrl = url.replace(/\/$/, '') + path
          const res = await axios.get(fullUrl, { timeout: 10000, headers: { 'User-Agent': 'Mozilla/5.0' } })
          const $ = cheerio.load(res.data as string)
          $('script, style, nav, footer, header').remove()
          const text = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 3000)
          siteText += `\n\n[${path || '/'}]\n${text}`
          if (siteText.length > 6000) break
        } catch { /* skip */ }
      }
    }
    if (!siteText.trim()) return reply.code(422).send({ error: 'Could not fetch site content. Check the URL and try again.' })

    // Build blueprint from selected segments if provided
    let blueprint = await geminiService.generateCampaignBlueprint(siteText, url, campaignType)

    // Override search queries from selected audience segments
    if (selectedSegments && selectedSegments.length > 0) {
      // Location is applied once by the scraper via campaign.location — don't bake it in here
      const allQueries = selectedSegments.flatMap((s) => s.search_queries)
      blueprint = {
        ...blueprint,
        // The scraper reads this to pick a lead source
        campaign_type: campaignType,
        campaign_name: analysis?.business_name ? `${analysis.business_name} — ${campaignType ?? 'Outreach'}` : blueprint.campaign_name,
        icp: selectedSegments.map((s) => s.name).join(', '),
        search_queries: [...new Set(allQueries)].slice(0, 10),
        offer_summary: analysis?.offer_one_liner ?? blueprint.offer_summary,
      }
    }

    const campaign = await prisma.campaign.create({
      data: {
        name: blueprint.campaign_name,
        niche: blueprint.icp,
        location: location?.trim() || 'Global',
        offerPrompt: blueprint.offer_summary,
        status: CampaignStatus.DRAFT_BLUEPRINT,
        generationMode: GenerationMode.AI_SITE,
        sourceUrl: url,
        aiBriefJson: blueprint as object,
      },
    })

    logger.info({ campaignId: campaign.id, url }, 'AI blueprint generated')
    return reply.code(201).send({ campaign_id: campaign.id, blueprint })
  })

  // Approve blueprint → move to REVIEW_LEADS
  app.post<{ Params: { id: string } }>('/api/campaigns/:id/approve-blueprint', async (req, reply) => {
    const { id } = req.params
    const updates = req.body as Partial<{ name: string; niche: string; offerPrompt: string; aiBriefJson: object }>

    const campaign = await prisma.campaign.findUnique({ where: { id } })
    if (!campaign) return reply.code(404).send({ error: 'Campaign not found' })
    if (campaign.status !== CampaignStatus.DRAFT_BLUEPRINT) {
      return reply.code(400).send({ error: 'Campaign is not in DRAFT_BLUEPRINT status' })
    }

    const updated = await prisma.campaign.update({
      where: { id },
      data: {
        ...(updates.name && { name: updates.name }),
        ...(updates.niche && { niche: updates.niche }),
        ...(updates.offerPrompt && { offerPrompt: updates.offerPrompt }),
        ...(updates.aiBriefJson && { aiBriefJson: updates.aiBriefJson }),
        status: CampaignStatus.REVIEW_LEADS,
      },
    })

    await scrapeQueue.add('scrape', { campaignId: id }, { attempts: 3, backoff: { type: 'exponential', delay: 10000 } })
    logger.info({ campaignId: id }, 'Blueprint approved, scrape queued')
    return updated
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

  app.delete<{ Params: { id: string } }>('/api/campaigns/:id', async (req, reply) => {
    const { id } = req.params
    // Leads and their sequences, replies and conversions cascade
    await prisma.campaign.delete({ where: { id } })
    return reply.send({ success: true })
  })
}
