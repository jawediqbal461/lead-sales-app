import { Worker, Job } from 'bullmq'
import { redis } from '../lib/redis'
import { prisma } from '../lib/prisma'
import { logger } from '../lib/logger'
import { scraperService } from '../services/scraper'
import { extractSocials, SocialProfiles } from '../services/social'
import { verifyQueue, queueQualify } from './queues'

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
      // Some map listings give a social page as the website; there is nothing to crawl there
      let socials: SocialProfiles = extractSocials(lead.website ?? '')
      const isSocialSite = !!(socials.instagram || socials.facebook)

      const host = lead.website ?? ''
      if (/youtube\.com\/(@|channel\/|c\/|user\/)/i.test(host)) {
        const channel = await scraperService.scrapeYouTubeChannel(host)
        context = channel.context ? `${context}\n${channel.context}`.trim() : context
        socials = channel.socials
        email = email ?? channel.emails[0] ?? null
      } else if (lead.website && !isSocialSite && !/tiktok\.com/i.test(host)) {
        const scraped = await scraperService.scrapeWebsite(lead.website)
        context = scraped.context
        socials = scraped.socials
        email = email ?? scraped.emails[0] ?? null

        // Try the contact page for whatever the homepage did not have
        if (!email || (!socials.instagram && !socials.facebook)) {
          const contact = await scraperService.scrapeContactPage(lead.website)
          email = email ?? contact.emails[0] ?? null
          socials = { ...contact.socials, ...socials }
        }
      }

      await prisma.lead.update({
        where: { id: leadId },
        data: {
          email,
          scrapedContext: context || lead.scrapedContext,
          instagramUrl: socials.instagram ?? lead.instagramUrl,
          facebookUrl: socials.facebook ?? lead.facebookUrl,
        },
      })

      await queueQualify(lead.campaignId)

      // Only verify addresses that have not been checked yet
      if (email && lead.emailStatus === 'PENDING') { // includes addresses typed in by hand
        await verifyQueue.add('verify', { leadId }, { attempts: 3 })
      }

      logger.debug({ leadId, hasEmail: !!email }, 'Enrich job complete')
    },
    { connection: redis, concurrency: 5 }
  )

  worker.on('failed', (job, err) => logger.error({ jobId: job?.id, err }, 'Enrich job failed'))
  return worker
}
