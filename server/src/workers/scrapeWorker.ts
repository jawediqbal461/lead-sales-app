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

      // Discover leads via Outscraper
      const places = await outscraperService.searchPlaces(campaign.niche, campaign.location, 50)
      logger.info({ campaignId, placesFound: places.length }, 'Outscraper results')

      await job.updateProgress(40)

      // Create lead records
      const createdLeads: string[] = []
      for (const place of places) {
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
