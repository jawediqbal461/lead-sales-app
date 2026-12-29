import nodemailer, { Transporter } from 'nodemailer'
import { prisma } from '../lib/prisma'
import { decrypt } from '../lib/crypto'
import { logger } from '../lib/logger'
import { config } from '../config'
import { Inbox } from '@prisma/client'

export interface SendOptions {
  to: string
  subject: string
  body: string
  inReplyTo?: string
  references?: string
}

export class MailerService {
  async selectHealthyInbox(): Promise<Inbox | null> {
    const inbox = await prisma.inbox.findFirst({
      where: {
        healthScore: { gt: 50 },
        isWarmupDone: true,
        sentToday: { lt: prisma.inbox.fields.dailyCap as unknown as number },
      },
      orderBy: { healthScore: 'desc' },
    })

    // Manual query since Prisma doesn't support field comparisons in where
    const inboxes = await prisma.inbox.findMany({
      where: {
        healthScore: { gt: 50 },
        isWarmupDone: true,
      },
      orderBy: { healthScore: 'desc' },
    })

    const available = inboxes.filter((i) => i.sentToday < i.dailyCap)
    if (available.length === 0) {
      logger.warn('No healthy inboxes with remaining daily quota')
      return null
    }
    return available[0]
  }

  private async createTransporter(inbox: Inbox): Promise<Transporter> {
    // Guard: never send from primary domain
    if (inbox.domain === config.primaryDomain || inbox.email.endsWith(`@${config.primaryDomain}`)) {
      throw new Error(`SECURITY: Cannot use primary domain ${config.primaryDomain} for cold outreach`)
    }

    const password = await decrypt(inbox.encryptedSecret)
    return nodemailer.createTransport({
      host: inbox.smtpHost,
      port: inbox.smtpPort,
      secure: inbox.smtpPort === 465,
      auth: { user: inbox.email, pass: password },
      tls: { rejectUnauthorized: false },
    })
  }

  async sendEmail(inbox: Inbox, options: SendOptions): Promise<string> {
    const transporter = await this.createTransporter(inbox)

    const msgOptions: Parameters<typeof transporter.sendMail>[0] = {
      from: inbox.email,
      to: options.to,
      subject: options.subject,
      text: options.body,
      html: options.body.replace(/\n/g, '<br>'),
    }

    if (options.inReplyTo) {
      msgOptions['In-Reply-To'] = options.inReplyTo
      msgOptions.references = options.references ?? options.inReplyTo
    }

    const info = await transporter.sendMail(msgOptions)
    const messageId = info.messageId as string

    // Increment daily counter
    await prisma.inbox.update({
      where: { id: inbox.id },
      data: { sentToday: { increment: 1 } },
    })

    logger.info({ to: options.to, messageId, inbox: inbox.email }, 'Email sent')
    return messageId
  }

  async resetDailyCounters(): Promise<void> {
    await prisma.inbox.updateMany({ data: { sentToday: 0 } })
    logger.info('Daily send counters reset')
  }

  async markInboxError(inboxId: string, error: string): Promise<void> {
    await prisma.inbox.update({
      where: { id: inboxId },
      data: {
        healthScore: { decrement: 10 },
        lastError: error,
      },
    })
  }
}

export const mailerService = new MailerService()
