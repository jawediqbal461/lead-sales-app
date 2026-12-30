import { Worker, Job } from 'bullmq'
import { redis } from '../lib/redis'
import { prisma } from '../lib/prisma'
import { logger } from '../lib/logger'
import { geminiService } from '../services/gemini'
import { typeOf } from '../services/campaignTypes'
import { verifierService } from '../services/verifier'

const BATCH = 10

export function startQualifyWorker(): Worker {
  const worker = new Worker<{ campaignId: string }>(
    'qualify',
    async (job: Job<{ campaignId: string }>) => {
      const { campaignId } = job.data
      const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } })
      if (!campaign) return

      // Track what was sent so a lead the model skips cannot loop forever
      const tried: string[] = []
      for (;;) {
        const leads = await prisma.lead.findMany({
          where: { campaignId, fitScore: null, scrapedContext: { not: null }, id: { notIn: tried }, NOT: { scrapedContext: { contains: 'scrape failed' } } },
          take: BATCH,
        })
        if (leads.length === 0) break
        tried.push(...leads.map((l) => l.id))

        const results = await geminiService.qualifyLeads(
          typeOf(campaign),
          `${campaign.offerPrompt}\nTARGET BUYERS: ${campaign.niche}`,
          leads.map((l, i) => ({
            i: i + 1,
            name: l.businessName,
            domain: (l.website ?? '').replace(/^https?:\/\//, ''),
            excerpt: (l.scrapedContext ?? '').slice(0, 350),
          }))
        )

        for (const fit of results) {
          const lead = leads[fit.i - 1]
          if (!lead || !Number.isFinite(fit.score)) continue
          await prisma.lead.update({
            where: { id: lead.id },
            data: {
              fitScore: Math.max(0, Math.min(100, Math.round(fit.score))),
              leadType: String(fit.type ?? 'other').slice(0, 30),
              fitReason: String(fit.reason ?? '').slice(0, 200),
              businessName: String(fit.company || lead.businessName).slice(0, 120),
              // Re-check the address too: older leads were accepted without a mail-server check
              ...(lead.email ? { emailStatus: await verifierService.verify(lead.email) } : {}),
            },
          })
        }
        // Stay under the free-tier request limits
        await new Promise((r) => setTimeout(r, 5000))
      }
      logger.info({ campaignId, checked: tried.length }, 'Lead scoring complete')
    },
    { connection: redis, concurrency: 1 }
  )
  worker.on('failed', (job, err) => logger.error({ jobId: job?.id, err: err.message }, 'Lead scoring failed'))
  return worker
}
