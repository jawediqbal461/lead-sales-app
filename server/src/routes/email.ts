import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { SequenceStatus } from '@prisma/client'
import { BrandSchema, getBrand, saveBrand } from '../services/brand'
import { ctaFor, renderEmail } from '../services/emailTemplate'
import { prepareEmail } from '../services/emailText'
import { mailerService } from '../services/mailer'

const DraftSchema = z.object({
  subject: z.string().max(300).default(''),
  body: z.string().max(8000),
  style: z.enum(['plain', 'branded']),
  kind: z.enum(['cold', 'reply']).default('cold'),
  campaignType: z.string().default('direct_outreach'),
  businessName: z.string().default('Example Company'),
  intent: z.string().optional(),
  /** Lets the Brand page preview changes before saving them */
  brand: BrandSchema.optional(),
})

async function compose(draft: z.infer<typeof DraftSchema>) {
  const brand = draft.brand ?? (await getBrand())
  const filled = prepareEmail(draft.subject, draft.body, draft.businessName)
  const email = renderEmail({
    body: filled?.body ?? draft.body,
    brand,
    style: draft.style,
    optOut: draft.kind === 'cold',
    cta: ctaFor(brand, draft.campaignType, draft.intent),
  })
  return { ...email, subject: filled?.subject ?? draft.subject, blocked: !filled, fromName: brand.senderName }
}

export async function emailRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/brand', async () => getBrand())

  app.put('/api/brand', async (req) => saveBrand(BrandSchema.parse(req.body)))

  app.post('/api/email/preview', async (req) => compose(DraftSchema.parse(req.body)))

  // Lets the user see an email in their own mailbox before any lead does
  app.post('/api/email/test', async (req, reply) => {
    const { to, ...rest } = DraftSchema.extend({ to: z.string().email() }).parse(req.body)
    const fail = (message: string) => reply.code(400).send({ error: message, message })

    const email = await compose(rest)
    if (email.blocked) return fail('The text still has a placeholder such as {{name}} or [Your Name].')
    const inbox = await mailerService.selectHealthyInbox()
    if (!inbox) return fail('No active inbox with room left today. Check Inbox Health.')

    await mailerService.sendEmail(inbox, { to, subject: `[TEST] ${email.subject || 'Preview'}`, html: email.html, text: email.text, fromName: email.fromName })
    return { sent: true }
  })

  // Edit a written email before it goes out
  app.patch<{ Params: { id: string } }>('/api/sequences/:id', async (req, reply) => {
    const data = z.object({ subject: z.string().trim().min(1).max(300), body: z.string().trim().min(1).max(8000) }).parse(req.body)
    const { count } = await prisma.emailSequence.updateMany({
      where: { id: req.params.id, sentAt: null, status: { in: [SequenceStatus.DRAFT, SequenceStatus.APPROVED] } },
      data,
    })
    if (!count) return reply.code(409).send({ error: 'This email can no longer be changed.', message: 'This email can no longer be changed.' })
    return { saved: true }
  })
}
