import { FastifyInstance } from 'fastify'
import { prisma } from '../lib/prisma'
import { mailerService } from '../services/mailer'
import { ReviewStatus } from '@prisma/client'
import { logger } from '../lib/logger'

export async function replyRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/replies', async (req) => {
    const { status } = req.query as { status?: ReviewStatus }
    return prisma.replyInbox.findMany({
      where: { reviewStatus: status ?? ReviewStatus.PENDING_HUMAN },
      include: { lead: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    })
  })

  app.get<{ Params: { id: string } }>('/api/replies/:id', async (req, reply) => {
    const r = await prisma.replyInbox.findUnique({
      where: { id: req.params.id },
      include: { lead: { include: { campaign: true } } },
    })
    if (!r) return reply.code(404).send({ error: 'Reply not found' })
    return r
  })

  // Approve and send AI draft reply
  app.post<{ Params: { id: string } }>('/api/replies/:id/send', async (req, reply) => {
    const r = await prisma.replyInbox.findUnique({
      where: { id: req.params.id },
      include: { lead: true },
    })
    if (!r) return reply.code(404).send({ error: 'Reply not found' })
    if (!r.lead.email) return reply.code(400).send({ error: 'Lead has no email' })

    const { editedReply } = req.body as { editedReply?: string }
    const bodyToSend = (editedReply ?? r.aiDraftReply ?? '').trim()
    if (!bodyToSend) {
      return reply.code(400).send({ error: 'Reply body is empty — write one before sending.' })
    }

    const inbox = await mailerService.selectHealthyInbox()
    if (!inbox) return reply.code(503).send({ error: 'No healthy inbox available' })

    await mailerService.sendEmail(inbox, {
      to: r.lead.email,
      subject: `Re: ${r.incomingSubject}`,
      body: bodyToSend,
    })

    const updated = await prisma.replyInbox.update({
      where: { id: req.params.id },
      data: {
        reviewStatus: editedReply ? ReviewStatus.EDITED_SENT : ReviewStatus.APPROVED_SENT,
        aiDraftReply: editedReply ?? r.aiDraftReply,
      },
    })

    logger.info({ replyId: req.params.id, to: r.lead.email }, 'Reply sent')
    return updated
  })

  // Dismiss a reply
  app.post<{ Params: { id: string } }>('/api/replies/:id/dismiss', async (req, reply) => {
    return prisma.replyInbox.update({
      where: { id: req.params.id },
      data: { reviewStatus: ReviewStatus.DISMISSED },
    })
  })

  // Update draft reply text
  app.patch<{ Params: { id: string } }>('/api/replies/:id', async (req, reply) => {
    const { aiDraftReply } = req.body as { aiDraftReply: string }
    return prisma.replyInbox.update({
      where: { id: req.params.id },
      data: { aiDraftReply },
    })
  })
}
