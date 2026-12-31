import { Worker, Job } from 'bullmq'
import { ImapFlow } from 'imapflow'
import { redis } from '../lib/redis'
import { prisma } from '../lib/prisma'
import { logger } from '../lib/logger'
import { decrypt } from '../lib/crypto'
import { geminiService } from '../services/gemini'
import { readReplyText } from '../services/replyText'
import { getBrand } from '../services/brand'
import { sendReplyAlert } from '../telegram/bot'
import { FunnelStage, SequenceStatus, AiIntent, ReviewStatus } from '@prisma/client'

export interface ImapPollJobData {
  inboxId: string
}

async function pollInbox(inboxId: string): Promise<void> {
  const inbox = await prisma.inbox.findUnique({ where: { id: inboxId } })
  if (!inbox) return

  const password = await decrypt(inbox.encryptedSecret)

  const client = new ImapFlow({
    host: inbox.imapHost,
    port: inbox.imapPort,
    secure: inbox.imapPort === 993,
    auth: { user: inbox.email, pass: password },
    logger: false,
  })

  client.on('error', (err) => logger.warn({ inboxId, err: err.message }, 'IMAP connection error'))

  try {
    await client.connect()
    const lock = await client.getMailboxLock('INBOX')

    try {
      // Unseen only — polling runs every 2 minutes, so re-reading seen mail
      // would re-create the same reply record hundreds of times a day
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000)
      const messages = client.fetch(
        { since, seen: false },
        { uid: true, envelope: true, source: true }
      )

      const processedUids: number[] = []
      for await (const msg of messages) {
        const fromEmail = msg.envelope?.from?.[0]?.address?.toLowerCase()
        if (!fromEmail || fromEmail === inbox.email.toLowerCase()) continue

        const inReplyTo = msg.envelope?.inReplyTo?.trim()
        // Match only on the sender's address or a reply to a message we sent. A condition
        // left undefined would match any lead that has emails at all.
        const lead = await prisma.lead.findFirst({
          where: {
            OR: [
              { email: { equals: fromEmail, mode: 'insensitive' as const } },
              ...(inReplyTo ? [{ sequences: { some: { messageId: inReplyTo } } }] : []),
            ],
            funnelStage: { notIn: [FunnelStage.UNSUBSCRIBED, FunnelStage.CONVERTED] },
          },
          include: { campaign: true },
        })

        // Other mail in this mailbox is the owner's: leave it untouched and unread
        if (!lead) continue

        processedUids.push(msg.uid)
        const subject = msg.envelope?.subject ?? ''
        const bodyText = msg.source ? await readReplyText(msg.source) : ''

        // Stop-on-reply: cancel all QUEUED sequences for this lead
        await prisma.emailSequence.updateMany({
          where: {
            leadId: lead.id,
            status: { in: [SequenceStatus.QUEUED, SequenceStatus.APPROVED] },
          },
          data: { status: SequenceStatus.CANCELLED },
        })

        await prisma.lead.update({
          where: { id: lead.id },
          data: { funnelStage: FunnelStage.REPLIED },
        })

        // AI classification
        // The List-Unsubscribe header produces exactly this; no need to ask the AI
        const classification = /^\s*unsubscribe\s*$/i.test(subject)
          ? { intent: AiIntent.NOT_INTERESTED, draftReply: '' }
          : await geminiService.classifyAndDraftReply(bodyText, lead.campaign.offerPrompt, await getBrand())

        // Auto-unsubscribe NOT_INTERESTED
        if (classification.intent === AiIntent.NOT_INTERESTED) {
          await prisma.lead.update({
            where: { id: lead.id },
            data: { funnelStage: FunnelStage.UNSUBSCRIBED },
          })
        }

        // Insert reply record
        const replyRecord = await prisma.replyInbox.create({
          data: {
            leadId: lead.id,
            incomingSubject: subject,
            incomingText: bodyText,
            aiIntent: classification.intent,
            aiDraftReply: classification.draftReply,
            messageId: msg.envelope?.messageId,
            reviewStatus: ReviewStatus.PENDING_HUMAN,
          },
        })

        // Send Telegram alert for actionable intents
        const alertableIntents: string[] = [AiIntent.INTERESTED, AiIntent.OBJECTION, AiIntent.PRICE_QUERY]
        if (alertableIntents.includes(classification.intent as string)) {
          const telegramMsgId = await sendReplyAlert({
            replyId: replyRecord.id,
            businessName: lead.businessName,
            intent: classification.intent,
            incomingText: bodyText,
            draftReply: classification.draftReply ?? '',
          })

          if (telegramMsgId) {
            await prisma.replyInbox.update({
              where: { id: replyRecord.id },
              data: { telegramMessageId: telegramMsgId },
            })
          }
        }

        logger.info(
          { leadId: lead.id, intent: classification.intent, fromEmail },
          'Reply processed'
        )
      }

      if (processedUids.length > 0) {
        await client.messageFlagsAdd({ uid: processedUids.join(',') }, ['\\Seen'], { uid: true })
      }
    } finally {
      lock.release()
    }
  } catch (err) {
    logger.error({ inboxId, err }, 'IMAP poll error')
    await prisma.inbox.update({
      where: { id: inboxId },
      data: { lastError: (err as Error).message },
    })
  } finally {
    // connect() may have failed, in which case logout throws and masks the real error
    await client.logout().catch(() => client.close())
  }
}

export function startImapWorker(): Worker {
  const worker = new Worker<ImapPollJobData>(
    'imap-poll',
    async (job: Job<ImapPollJobData>) => {
      await pollInbox(job.data.inboxId)
    },
    { connection: redis, concurrency: 2 }
  )

  worker.on('failed', (job, err) => logger.error({ jobId: job?.id, err }, 'IMAP poll job failed'))
  return worker
}

const POLL_EVERY_MS = 2 * 60 * 1000

export async function scheduleInboxPolling(inboxId: string): Promise<void> {
  const { imapPollQueue } = await import('./queues')
  await imapPollQueue.add(
    `poll-${inboxId}`,
    { inboxId },
    { repeat: { every: POLL_EVERY_MS }, jobId: `imap-${inboxId}` }
  )
}

export async function unscheduleInboxPolling(inboxId: string): Promise<void> {
  const { imapPollQueue } = await import('./queues')
  await imapPollQueue.removeRepeatable(`poll-${inboxId}`, { every: POLL_EVERY_MS }, `imap-${inboxId}`)
}

export async function scheduleImapPolling(): Promise<void> {
  const inboxes = await prisma.inbox.findMany({ where: { isWarmupDone: true } })
  for (const inbox of inboxes) {
    await scheduleInboxPolling(inbox.id)
  }
  logger.info({ inboxCount: inboxes.length }, 'IMAP polling scheduled')
}
