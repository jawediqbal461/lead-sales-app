import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { logger } from '../lib/logger'
import { scrapeQueue, enrichQueue, queueQualify } from '../workers/queues'
import { CampaignStatus, EmailStatus, FunnelStage, GenerationMode } from '@prisma/client'
import axios from 'axios'
import * as cheerio from 'cheerio'
import { geminiService } from '../services/gemini'
import { CAMPAIGN_TYPES, OFF_TARGET, campaignType as typeFor, typeOf } from '../services/campaignTypes'

const UpdateCampaignSchema = z.object({
  status: z.nativeEnum(CampaignStatus).optional(),
  name: z.string().trim().min(1).optional(),
  offerPrompt: z.string().trim().min(10).optional(),
  campaignType: z.enum(['direct_outreach', 'influencer', 'affiliate', 'ecommerce']).optional(),
})

const EmptyCampaignSchema = z.object({
  name: z.string().trim().min(1),
  campaignType: z.enum(['direct_outreach', 'influencer', 'affiliate', 'ecommerce']),
  offerPrompt: z.string().trim().min(10),
})

const CreateCampaignSchema = z.object({
  name: z.string().min(1),
  niche: z.string().min(1),
  location: z.string().min(1),
  offerPrompt: z.string().min(10),
  dailyLimit: z.number().int().min(1).max(100).default(20),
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
    const campaign = await prisma.campaign.findUnique({ where: { id: req.params.id } })
    if (campaign) {
      await prisma.lead.updateMany({
        where: { campaignId: campaign.id, leadType: { notIn: [...typeOf(campaign).leadTypes, ...OFF_TARGET] }, fitScore: { not: null } },
        data: { fitScore: null },
      })
    }
    const queued = await prisma.lead.count({
      where: { campaignId: req.params.id, fitScore: null, scrapedContext: { not: null } },
    })
    if (queued) await queueQualify(req.params.id, 0)
    return { queued }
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
    const { url, campaignType, selectedSegments, siteText: cachedSiteText, analysis, location, tone, offer } = req.body as {
      url: string; campaignType?: string; selectedSegments?: import('../services/gemini').AudienceSegment[]
      siteText?: string; analysis?: import('../services/gemini').SiteAnalysis; location?: string; tone?: string
      offer?: string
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

    if (offer?.trim()) blueprint = { ...blueprint, offer_summary: offer.trim() }

    const campaign = await prisma.campaign.create({
      data: {
        name: blueprint.campaign_name,
        niche: blueprint.icp,
        location: location?.trim() || 'Global',
        offerPrompt: blueprint.offer_summary,
        campaignType: typeFor(campaignType).key,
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
  app.patch<{ Params: { id: string } }>('/api/campaigns/:id', async (req) => {
    const data = UpdateCampaignSchema.parse(req.body)
    return prisma.campaign.update({ where: { id: req.params.id }, data })
  })

  app.get('/api/campaign-types', async () => Object.values(CAMPAIGN_TYPES))

  // A campaign to hold the user's own leads: nothing is searched for
  app.post('/api/campaigns/empty', async (req, reply) => {
    const body = EmptyCampaignSchema.parse(req.body)
    const type = typeFor(body.campaignType)
    const campaign = await prisma.campaign.create({
      data: {
        name: body.name,
        niche: type.label,
        location: 'Global',
        offerPrompt: body.offerPrompt,
        campaignType: type.key,
        status: CampaignStatus.REVIEW_LEADS,
      },
    })
    return reply.code(201).send(campaign)
  })

  app.delete<{ Params: { id: string } }>('/api/campaigns/:id', async (req, reply) => {
    const { id } = req.params
    // Leads and their sequences, replies and conversions cascade
    await prisma.campaign.delete({ where: { id } })
    return reply.send({ success: true })
  })
}
