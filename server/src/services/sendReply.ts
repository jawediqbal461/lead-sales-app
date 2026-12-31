import { prisma } from '../lib/prisma'
import { AiIntent, Lead, Campaign, ReplyInbox } from '@prisma/client'
import { mailerService } from './mailer'
import { getBrand } from './brand'
import { ctaFor, EmailStyle, renderEmail } from './emailTemplate'
import { typeOf } from './campaignTypes'

const WARM: AiIntent[] = [AiIntent.INTERESTED, AiIntent.OBJECTION, AiIntent.PRICE_QUERY]

/** Sends an answer in the same email thread. Returns false when no inbox is available. */
export async function sendReplyEmail(
  reply: ReplyInbox & { lead: Lead & { campaign: Campaign } },
  body: string,
  style?: EmailStyle
): Promise<boolean> {
  const inbox = await mailerService.selectHealthyInbox()
  if (!inbox || !reply.lead.email) return false
  const brand = await getBrand()

  await mailerService.sendEmail(inbox, {
    to: reply.lead.email,
    subject: /^re:/i.test(reply.incomingSubject) ? reply.incomingSubject : `Re: ${reply.incomingSubject}`,
    ...renderEmail({
      body,
      brand,
      style: style ?? (WARM.includes(reply.aiIntent) ? 'branded' : 'plain'),
      optOut: false,
      cta: ctaFor(brand, typeOf(reply.lead.campaign).key, reply.aiIntent),
    }),
    fromName: brand.senderName,
    inReplyTo: reply.messageId ?? undefined,
  })
  return true
}
