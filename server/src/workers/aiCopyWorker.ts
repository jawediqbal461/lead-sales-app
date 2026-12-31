import { Worker, Job } from 'bullmq'
import { redis } from '../lib/redis'
import { prisma } from '../lib/prisma'
import { logger } from '../lib/logger'
import { geminiService } from '../services/gemini'
import { typeOf } from '../services/campaignTypes'
import { getBrand } from '../services/brand'
import { CampaignStatus, EmailStatus, FunnelStage } from '@prisma/client'

export interface AiCopyJobData {
  campaignId: string
}

export function startAiCopyWorker(): Worker {
  const worker = new Worker<AiCopyJobData>(
    'ai-copy',
    async (job: Job<AiCopyJobData>) => {
      const { campaignId } = job.data
      logger.info({ campaignId }, 'AI copy job started')

      const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } })
      if (!campaign) throw new Error(`Campaign ${campaignId} not found`)

      // Get approved leads (LEAD_APPROVED status, email is VALID or RISKY)
      const leads = await prisma.lead.findMany({
        where: {
          campaignId,
          funnelStage: FunnelStage.LEAD_APPROVED,
          emailStatus: { in: [EmailStatus.VALID, EmailStatus.RISKY] },
          email: { not: null },
        },
      })

      logger.info({ campaignId, leadsToProcess: leads.length }, 'Generating AI sequences')

      let processed = 0
      for (const lead of leads) {
        try {
          const context = `Business: ${lead.businessName}\nWebsite: ${lead.website ?? 'N/A'}\n${lead.scrapedContext ?? ''}`
          const sequence = await geminiService.generateSequence(context, campaign.offerPrompt, typeOf(campaign), (campaign.aiBriefJson as { tone?: string } | null)?.tone, (await getBrand()).knowledge)

          // Create 3 sequence steps
          await prisma.emailSequence.createMany({
            data: [
              {
                leadId: lead.id,
                stepNumber: 1,
                subject: sequence.step1.subject,
                body: sequence.step1.body,
              },
              {
                leadId: lead.id,
                stepNumber: 2,
                subject: sequence.step2.subject,
                body: sequence.step2.body,
              },
              {
                leadId: lead.id,
                stepNumber: 3,
                subject: sequence.step3.subject,
                body: sequence.step3.body,
              },
            ],
            skipDuplicates: true,
          })

          await prisma.lead.update({
            where: { id: lead.id },
            data: { funnelStage: FunnelStage.COPY_APPROVED },
          })

          processed++
          await job.updateProgress(Math.round((processed / leads.length) * 100))
        } catch (err) {
          logger.error({ leadId: lead.id, err: (err as Error).message }, 'Failed to generate sequence for lead')
        }
        // Stay under the free-tier request limits
        await new Promise((r) => setTimeout(r, 6000))
      }

      await prisma.campaign.update({
        where: { id: campaignId },
        data: { status: CampaignStatus.REVIEW_COPY },
      })

      logger.info({ campaignId, processed }, 'AI copy job complete')
      // Retry later: finished leads have moved on, so only the failed ones are picked up again
      if (processed < leads.length) throw new Error(`${leads.length - processed} leads still need email copy`)
    },
    { connection: redis, concurrency: 1 }
  )

  worker.on('failed', (job, err) => logger.error({ jobId: job?.id, err }, 'AI copy job failed'))
  return worker
}
