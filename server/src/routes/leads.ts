import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { geminiService } from '../services/gemini'
import { FunnelStage } from '@prisma/client'

const UpdateLeadSchema = z.object({
  funnelStage: z.nativeEnum(FunnelStage).optional(),
  email: z.string().email().optional(),
  dmSentAt: z.coerce.date().nullable().optional(),
})

export async function leadRoutes(app: FastifyInstance): Promise<void> {
  app.get<{ Querystring: { campaignId?: string; stage?: string } }>('/api/leads', async (req) => {
    const { campaignId, stage } = req.query
    return prisma.lead.findMany({
      where: {
        campaignId: campaignId ?? undefined,
        funnelStage: stage ? (stage as FunnelStage) : undefined,
      },
      include: { sequences: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    })
  })

  app.get<{ Params: { id: string } }>('/api/leads/:id', async (req, reply) => {
    const lead = await prisma.lead.findUnique({
      where: { id: req.params.id },
      include: { sequences: true, replies: true, conversions: true },
    })
    if (!lead) return reply.code(404).send({ error: 'Lead not found' })
    return lead
  })

  // Draft only: the user sends it by hand from their own account
  app.post<{ Params: { id: string } }>('/api/leads/:id/dm-draft', async (req, reply) => {
    const lead = await prisma.lead.findUnique({ where: { id: req.params.id }, include: { campaign: true } })
    if (!lead) return reply.code(404).send({ error: 'Lead not found' })
    const context = `${lead.businessName}\n${lead.website ?? ''}\n${(lead.scrapedContext ?? '').slice(0, 1200)}`
    return geminiService.draftDirectMessage(context, lead.campaign.offerPrompt)
  })

  app.patch<{ Params: { id: string } }>('/api/leads/:id', async (req, reply) => {
    const { id } = req.params
    const data = UpdateLeadSchema.parse(req.body)
    return prisma.lead.update({ where: { id }, data })
  })

  app.delete<{ Params: { id: string } }>('/api/leads/:id', async (req, reply) => {
    await prisma.lead.delete({ where: { id: req.params.id } })
    return reply.code(204).send()
  })
}
