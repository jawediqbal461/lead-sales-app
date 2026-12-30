import { FastifyInstance, FastifyRequest } from 'fastify'
import { createHmac, timingSafeEqual } from 'crypto'
import Stripe from 'stripe'
import { prisma } from '../lib/prisma'
import { logger } from '../lib/logger'
import { config } from '../config'
import { ConversionSource, ConversionStatus, FunnelStage, SequenceStatus } from '@prisma/client'

async function convertLead(leadId: string, source: ConversionSource, amountCents?: number, currency?: string, externalRef?: string): Promise<void> {
  // Cancel remaining sequences
  await prisma.emailSequence.updateMany({
    where: {
      leadId,
      status: { in: [SequenceStatus.QUEUED, SequenceStatus.APPROVED] },
    },
    data: { status: SequenceStatus.CANCELLED },
  })

  await prisma.lead.update({
    where: { id: leadId },
    data: { funnelStage: FunnelStage.CONVERTED },
  })

  await prisma.conversion.create({
    data: { leadId, source, amountCents, currency, externalRef, status: ConversionStatus.BOOKED },
  })

  logger.info({ leadId, source }, 'Lead converted')
}

function verifyHmac(payload: string, secret: string, signature: string): boolean {
  const expected = createHmac('sha256', secret).update(payload).digest('hex')
  try {
    return timingSafeEqual(Buffer.from(signature), Buffer.from(expected))
  } catch {
    return false
  }
}

export async function webhookRoutes(app: FastifyInstance): Promise<void> {
  // Cal.com webhook
  app.post('/webhooks/calcom', {
    config: { rawBody: true },
  }, async (req, reply) => {
    const sig = req.headers['x-cal-signature-256'] as string ?? ''
    const rawBody = (req as FastifyRequest & { rawBody?: Buffer }).rawBody?.toString() ?? JSON.stringify(req.body)

    // These endpoints sit outside auth and mutate funnel state, so an
    // unconfigured secret must reject rather than wave the request through
    if (!config.calcomWebhookSecret) {
      logger.error('CALCOM_WEBHOOK_SECRET not set — rejecting webhook')
      return reply.code(503).send({ error: 'Webhook not configured' })
    }
    if (!verifyHmac(rawBody, config.calcomWebhookSecret, sig)) {
      return reply.code(401).send({ error: 'Invalid signature' })
    }

    const body = req.body as Record<string, unknown>
    const triggerEvent = body.triggerEvent as string
    const payload = body.payload as Record<string, unknown>

    if (triggerEvent === 'BOOKING_CREATED') {
      const attendeeEmail = (payload.attendees as Array<{ email: string }>)?.[0]?.email
      if (attendeeEmail) {
        const lead = await prisma.lead.findFirst({ where: { email: attendeeEmail } })
        if (lead) {
          await convertLead(lead.id, ConversionSource.CAL_COM, undefined, undefined, payload.uid as string)
          await prisma.lead.update({ where: { id: lead.id }, data: { funnelStage: FunnelStage.BOOKED } })
        }
      }
    }
    return { received: true }
  })

  // Paddle webhook
  app.post('/webhooks/paddle', async (req, reply) => {
    const sig = req.headers['paddle-signature'] as string ?? ''
    const rawBody = (req as FastifyRequest & { rawBody?: Buffer }).rawBody?.toString() ?? JSON.stringify(req.body)

    if (!config.paddleWebhookSecret) {
      logger.error('PADDLE_WEBHOOK_SECRET not set — rejecting webhook')
      return reply.code(503).send({ error: 'Webhook not configured' })
    }
    if (!verifyHmac(rawBody, config.paddleWebhookSecret, sig)) {
      return reply.code(401).send({ error: 'Invalid signature' })
    }

    const body = req.body as Record<string, unknown>
    const eventType = body.event_type as string
    const data = body.data as Record<string, unknown>

    if (eventType === 'transaction.completed' || eventType === 'subscription.activated') {
      const customerEmail = (data.customer as Record<string, string>)?.email
      const amountCents = Math.round(parseFloat((data.total as string) ?? '0') * 100)
      const currency = (data.currency_code as string) ?? 'USD'
      const txId = data.id as string

      if (customerEmail) {
        const lead = await prisma.lead.findFirst({ where: { email: customerEmail } })
        if (lead) {
          await convertLead(lead.id, ConversionSource.PADDLE, amountCents, currency, txId)
          await prisma.conversion.updateMany({
            where: { leadId: lead.id, source: ConversionSource.PADDLE },
            data: { status: ConversionStatus.PAID },
          })
        }
      }
    }
    return { received: true }
  })

  // Stripe webhook
  app.post('/webhooks/stripe', {
    config: { rawBody: true },
  }, async (req, reply) => {
    const sig = req.headers['stripe-signature'] as string ?? ''
    const rawBody = (req as FastifyRequest & { rawBody?: Buffer }).rawBody

    if (!rawBody) return reply.code(400).send({ error: 'No raw body' })

    let event: Stripe.Event
    try {
      const stripe = new Stripe(process.env.STRIPE_SECRET_KEY ?? '', { apiVersion: '2025-02-24.acacia' })
      event = stripe.webhooks.constructEvent(rawBody, sig, config.stripeWebhookSecret)
    } catch (err) {
      return reply.code(400).send({ error: `Webhook signature verification failed: ${(err as Error).message}` })
    }

    if (event.type === 'checkout.session.completed' || event.type === 'payment_intent.succeeded') {
      const session = event.data.object as Stripe.Checkout.Session
      const customerEmail = session.customer_email ?? (session.customer_details as { email?: string })?.email
      const amountCents = session.amount_total ?? 0
      const currency = session.currency ?? 'USD'

      if (customerEmail) {
        const lead = await prisma.lead.findFirst({ where: { email: customerEmail } })
        if (lead) {
          await convertLead(lead.id, ConversionSource.STRIPE, amountCents, currency.toUpperCase(), event.id)
          await prisma.conversion.updateMany({
            where: { leadId: lead.id, source: ConversionSource.STRIPE },
            data: { status: ConversionStatus.PAID },
          })
        }
      }
    }
    return { received: true }
  })

  // Manual CRM override
  app.post<{ Params: { leadId: string } }>('/api/leads/:leadId/convert', async (req, reply) => {
    const { leadId } = req.params
    const { status, amountCents, currency } = req.body as {
      status: 'WON' | 'LOST'
      amountCents?: number
      currency?: string
    }

    await prisma.lead.update({
      where: { id: leadId },
      data: { funnelStage: status === 'WON' ? FunnelStage.CONVERTED : FunnelStage.UNSUBSCRIBED },
    })

    if (status === 'WON') {
      await prisma.conversion.create({
        data: {
          leadId,
          source: ConversionSource.MANUAL,
          amountCents,
          currency,
          status: ConversionStatus.WON,
        },
      })
    }

    return { success: true }
  })
}
