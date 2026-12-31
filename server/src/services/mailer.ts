import nodemailer, { Transporter } from 'nodemailer'
import { ImapFlow } from 'imapflow'
import { prisma } from '../lib/prisma'
import { decrypt } from '../lib/crypto'
import { logger } from '../lib/logger'
import { config } from '../config'
import { Inbox } from '@prisma/client'

export interface SendOptions {
  to: string
  subject: string
  text: string
  html: string
  fromName?: string
  /** Adds the List-Unsubscribe header mail providers expect on outreach */
  unsubscribable?: boolean
  inReplyTo?: string
  references?: string
}

export interface LoginDetails {
  email: string
  password: string
  smtpHost: string
  smtpPort: number
  imapHost: string
  imapPort: number
}

export class MailerService {
  /** Returns why sending or reply-reading would fail, or null when both work. */
  async testLogin(d: LoginDetails): Promise<string | null> {
    const auth = { user: d.email, pass: d.password }
    try {
      await nodemailer
        .createTransport({ host: d.smtpHost, port: d.smtpPort, secure: d.smtpPort === 465, auth, connectionTimeout: 15000, greetingTimeout: 15000 })
        .verify()
    } catch (err) {
      return `SMTP (sending) failed: ${(err as Error).message}`
    }

    const client = new ImapFlow({ host: d.imapHost, port: d.imapPort, secure: d.imapPort === 993, auth, logger: false, connectionTimeout: 15000 })
    client.on('error', () => {}) // an unhandled 'error' event would stop the whole server
    try {
      await client.connect()
      await client.logout()
    } catch (err) {
      client.close()
      return `IMAP (replies) failed: ${(err as Error).message}`
    }
    return null
  }

  async selectHealthyInbox(): Promise<Inbox | null> {
    // Filtered in JS because Prisma can't compare two columns in a where clause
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
    })
  }

  async sendEmail(inbox: Inbox, options: SendOptions): Promise<string> {
    const transporter = await this.createTransporter(inbox)

    const msgOptions: Parameters<typeof transporter.sendMail>[0] = {
      from: options.fromName ? { name: options.fromName, address: inbox.email } : inbox.email,
      to: options.to,
      subject: options.subject,
      text: options.text,
      html: options.html,
      ...(options.unsubscribable ? { list: { unsubscribe: `${inbox.email}?subject=unsubscribe` } } : {}),
    }

    if (options.inReplyTo) {
      msgOptions.inReplyTo = options.inReplyTo
      msgOptions.references = options.references ?? options.inReplyTo
    }

    let info
    try {
      info = await transporter.sendMail(msgOptions)
    } catch (err) {
      await this.markInboxError(inbox.id, (err as Error).message)
      throw err
    }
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
