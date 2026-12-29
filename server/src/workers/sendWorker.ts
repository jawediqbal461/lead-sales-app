import { Worker, Job } from 'bullmq'
import { redis } from '../lib/redis'
import { prisma } from '../lib/prisma'
import { logger } from '../lib/logger'
import { mailerService } from '../services/mailer'
import { FunnelStage, SequenceStatus } from '@prisma/client'
import { config } from '../config'

export interface SendJobData {
  sequenceId: string
}

function jitterDelay(): number {
  const min = config.sendJitterMinMs
  const max = config.sendJitterMaxMs
  return Math.floor(Math.random() * (max - min + 1)) + min
}

export function startSendWorker(): Worker {
  const worker = new Worker<SendJobData>(
    'send',
    async (job: Job<SendJobData>) => {
      const { sequenceId } = job.data

      const sequence = await prisma.emailSequence.findUnique({
        where: { id: sequenceId },
        include: { lead: { include: { campaign: true } } },
      })

      if (!sequence) throw new Error(`Sequence ${sequenceId} not found`)

      // Stop if cancelled (stop-on-reply)
      if (sequence.status === SequenceStatus.CANCELLED) {
        logger.info({ sequenceId }, 'Sequence cancelled — skipping send')
        return
      }

      // Stop if lead replied or unsubscribed
      const blockedStages: FunnelStage[] = [FunnelStage.REPLIED, FunnelStage.UNSUBSCRIBED, FunnelStage.CONVERTED]
      if (blockedStages.includes(sequence.lead.funnelStage)) {
        logger.info({ sequenceId, funnelStage: sequence.lead.funnelStage }, 'Lead not in sendable state — skipping')
        await prisma.emailSequence.update({ where: { id: sequenceId }, data: { status: SequenceStatus.CANCELLED } })
        return
      }

      if (!sequence.lead.email) {
        await prisma.emailSequence.update({ where: { id: sequenceId }, data: { status: SequenceStatus.FAILED } })
        throw new Error('Lead has no email address')
      }

      const inbox = await mailerService.selectHealthyInbox()
      if (!inbox) {
        throw new Error('No healthy inbox with remaining quota — will retry')
      }

      // Apply jitter delay
      const delay = jitterDelay()
      await new Promise((r) => setTimeout(r, delay))

      // Re-check status after delay (another job might have cancelled)
      const fresh = await prisma.emailSequence.findUnique({ where: { id: sequenceId } })
      if (fresh?.status === SequenceStatus.CANCELLED) {
        logger.info({ sequenceId }, 'Sequence cancelled during jitter — skipping')
        return
      }

      const messageId = await mailerService.sendEmail(inbox, {
        to: sequence.lead.email,
        subject: sequence.subject,
        body: sequence.body,
      })

      await prisma.emailSequence.update({
        where: { id: sequenceId },
        data: {
          status: SequenceStatus.SENT,
          sentAt: new Date(),
          messageId,
        },
      })

      await prisma.lead.update({
        where: { id: sequence.leadId },
        data: { funnelStage: FunnelStage.CONTACTED },
      })

      logger.info({ sequenceId, stepNumber: sequence.stepNumber, to: sequence.lead.email }, 'Email sent successfully')
    },
    { connection: redis, concurrency: 3 }
  )

  worker.on('failed', async (job, err) => {
    logger.error({ jobId: job?.id, err }, 'Send job failed')
    if (job?.data.sequenceId) {
      await prisma.emailSequence.update({
        where: { id: job.data.sequenceId },
        data: { status: SequenceStatus.FAILED },
      }).catch(() => {})
    }
  })

  return worker
}
