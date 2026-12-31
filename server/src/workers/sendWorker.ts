import { Worker, Job } from 'bullmq'
import { redis } from '../lib/redis'
import { prisma } from '../lib/prisma'
import { logger } from '../lib/logger'
import { mailerService } from '../services/mailer'
import { prepareEmail } from '../services/emailText'
import { getBrand } from '../services/brand'
import { ctaFor, renderEmail } from '../services/emailTemplate'
import { typeOf } from '../services/campaignTypes'
import { FunnelStage, SequenceStatus } from '@prisma/client'

export interface SendJobData {
  sequenceId: string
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
      const blockedStages: FunnelStage[] = [FunnelStage.REPLIED, FunnelStage.BOOKED, FunnelStage.UNSUBSCRIBED, FunnelStage.CONVERTED]
      if (blockedStages.includes(sequence.lead.funnelStage)) {
        logger.info({ sequenceId, funnelStage: sequence.lead.funnelStage }, 'Lead not in sendable state — skipping')
        await prisma.emailSequence.update({ where: { id: sequenceId }, data: { status: SequenceStatus.CANCELLED } })
        return
      }

      if (!sequence.lead.email) {
        await prisma.emailSequence.update({ where: { id: sequenceId }, data: { status: SequenceStatus.FAILED } })
        throw new Error('Lead has no email address')
      }

      const email = prepareEmail(sequence.subject, sequence.body, sequence.lead.businessName)
      if (!email) {
        logger.error({ sequenceId }, 'Email still contains a placeholder — not sent')
        await prisma.emailSequence.update({ where: { id: sequenceId }, data: { status: SequenceStatus.FAILED } })
        return
      }

      const inbox = await mailerService.selectHealthyInbox()
      if (!inbox) {
        throw new Error('No healthy inbox with remaining quota — will retry')
      }

      const brand = await getBrand()
      const messageId = await mailerService.sendEmail(inbox, {
        to: sequence.lead.email,
        subject: email.subject,
        ...renderEmail({
          body: email.body,
          brand,
          style: brand.coldStyle,
          optOut: true,
          cta: ctaFor(brand, typeOf(sequence.lead.campaign).key),
        }),
        fromName: brand.senderName,
        unsubscribable: true,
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
    logger.error({ jobId: job?.id, err: err.message }, 'Send job failed')
    if (!job?.data.sequenceId) return

    // Only give up once BullMQ has exhausted its retries
    const attemptsAllowed = job.opts.attempts ?? 1
    if (job.attemptsMade < attemptsAllowed) return

    await prisma.emailSequence.update({
      where: { id: job.data.sequenceId },
      data: { status: SequenceStatus.FAILED },
    }).catch(() => {})
  })

  return worker
}
