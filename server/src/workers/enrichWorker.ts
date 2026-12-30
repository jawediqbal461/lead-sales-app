import { Worker, Job } from 'bullmq'
import { redis } from '../lib/redis'
import { prisma } from '../lib/prisma'
import { logger } from '../lib/logger'
import { scraperService } from '../services/scraper'
import { verifyQueue } from './queues'

export interface EnrichJobData {
  leadId: string
}

export function startEnrichWorker(): Worker {
  const worker = new Worker<EnrichJobData>(
    'enrich',
    async (job: Job<EnrichJobData>) => {
      const { leadId } = job.data
      const lead = await prisma.lead.findUnique({ where: { id: leadId } })
      if (!lead) throw new Error(`Lead ${leadId} not found`)

      let email = lead.email
      let context = lead.scrapedContext ?? ''

      if (lead.website) {
        const scraped = await scraperService.scrapeWebsite(lead.website)
        context = scraped.context

        // If the discovery source gave no email, try the contact page
        if (!email && scraped.emails.length > 0) {
          email = scraped.emails[0]
        } else if (!email) {
          const contactEmails = await scraperService.scrapeContactPage(lead.website)
          if (contactEmails.length > 0) email = contactEmails[0]
        }
      }

      await prisma.lead.update({
        where: { id: leadId },
        data: {
          email: email ?? lead.email,
          scrapedContext: context || lead.scrapedContext,
        },
      })

      // Queue verification if we have an email
      if (email) {
        await verifyQueue.add('verify', { leadId }, { attempts: 3 })
      }

      logger.debug({ leadId, hasEmail: !!email }, 'Enrich job complete')
    },
    { connection: redis, concurrency: 5 }
  )

  worker.on('failed', (job, err) => logger.error({ jobId: job?.id, err }, 'Enrich job failed'))
  return worker
}
