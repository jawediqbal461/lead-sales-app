import { Worker, Job } from 'bullmq'
import { redis } from '../lib/redis'
import { prisma } from '../lib/prisma'
import { logger } from '../lib/logger'
import { outscraperService } from '../services/outscraper'
import { scraperService } from '../services/scraper'
import { enrichQueue } from './queues'
import { CampaignStatus } from '@prisma/client'

export interface ScrapeJobData {
  campaignId: string
}

export function startScrapeWorker(): Worker {
  const worker = new Worker<ScrapeJobData>(
    'scrape',
    async (job: Job<ScrapeJobData>) => {
      const { campaignId } = job.data
      logger.info({ campaignId }, 'Scrape job started')

      const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } })
      if (!campaign) throw new Error(`Campaign ${campaignId} not found`)

      await job.updateProgress(10)

      // AI campaigns store targeted search queries in the blueprint; fall back to the niche field
      const brief = campaign.aiBriefJson as { search_queries?: string[] } | null
      const queries = brief?.search_queries?.length ? brief.search_queries : [campaign.niche]
      const perQuery = Math.max(10, Math.ceil(50 / queries.length))

      const places = (
        await Promise.all(
          queries.map((q) =>
            outscraperService
              .searchPlaces(q, campaign.location, perQuery)
              .catch((err) => {
                logger.warn({ campaignId, query: q, err: (err as Error).message }, 'Query failed')
                return []
              })
          )
        )
      ).flat()
      logger.info({ campaignId, queries: queries.length, placesFound: places.length }, 'Outscraper results')

      await job.updateProgress(40)

      // Create lead records, skipping duplicates across queries
      const createdLeads: string[] = []
      const seen = new Set<string>()
      for (const place of places) {
        const key = (place.website || place.name || '').toLowerCase().trim()
        if (!key || seen.has(key)) continue
        seen.add(key)
        const lead = await prisma.lead.create({
          data: {
            campaignId,
            businessName: place.name,
            website: place.website,
            phone: place.phone,
            email: place.email,
          },
        })
        createdLeads.push(lead.id)
      }

      await job.updateProgress(70)

      // Enqueue enrichment jobs
      for (const leadId of createdLeads) {
        await enrichQueue.add('enrich', { leadId }, { attempts: 3, backoff: { type: 'exponential', delay: 5000 } })
      }

      // Update campaign status
      await prisma.campaign.update({
        where: { id: campaignId },
        data: { status: CampaignStatus.REVIEW_LEADS },
      })

      await job.updateProgress(100)
      logger.info({ campaignId, leadsCreated: createdLeads.length }, 'Scrape job complete')
    },
    { connection: redis, concurrency: 2 }
  )

  worker.on('failed', (job, err) => logger.error({ jobId: job?.id, err }, 'Scrape job failed'))
  return worker
}
