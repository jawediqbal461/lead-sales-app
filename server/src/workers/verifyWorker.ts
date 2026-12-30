import { Worker, Job } from 'bullmq'
import { redis } from '../lib/redis'
import { prisma } from '../lib/prisma'
import { logger } from '../lib/logger'
import { verifierService } from '../services/verifier'
import { FunnelStage } from '@prisma/client'

export interface VerifyJobData {
  leadId: string
}

export function startVerifyWorker(): Worker {
  const worker = new Worker<VerifyJobData>(
    'verify',
    async (job: Job<VerifyJobData>) => {
      const { leadId } = job.data
      const lead = await prisma.lead.findUnique({ where: { id: leadId } })
      if (!lead?.email) {
        logger.debug({ leadId }, 'No email to verify')
        return
      }

      const emailStatus = await verifierService.verify(lead.email)

      await prisma.lead.update({
        where: { id: leadId },
        data: {
          emailStatus,
          // Never move a lead that is already further along back to the start
          funnelStage: lead.funnelStage === FunnelStage.NEW ? FunnelStage.VERIFIED : lead.funnelStage,
        },
      })

      logger.debug({ leadId, email: lead.email, emailStatus }, 'Verify job complete')
    },
    { connection: redis, concurrency: 3 }
  )

  worker.on('failed', (job, err) => logger.error({ jobId: job?.id, err }, 'Verify job failed'))
  return worker
}
