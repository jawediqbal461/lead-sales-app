import { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { encrypt } from '../lib/crypto'
import { config } from '../config'
import { mailerService } from '../services/mailer'
import { scheduleInboxPolling, unscheduleInboxPolling } from '../workers/imapWorker'

const UpdateInboxSchema = z.object({
  dailyCap: z.number().int().min(1).max(200).optional(),
  isWarmupDone: z.boolean().optional(),
  healthScore: z.number().int().min(0).max(100).optional(),
})

const CreateInboxSchema = z.object({
  domain: z.string().min(1),
  email: z.string().email(),
  smtpHost: z.string(),
  smtpPort: z.number().int().default(587),
  imapHost: z.string(),
  imapPort: z.number().int().default(993),
  password: z.string().min(1),
  dailyCap: z.number().int().min(1).max(200).default(30),
  isWarmupDone: z.boolean().default(false),
})

export async function inboxRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/inboxes', async () => {
    const inboxes = await prisma.inbox.findMany({
      select: {
        id: true,
        domain: true,
        email: true,
        smtpHost: true,
        smtpPort: true,
        imapHost: true,
        imapPort: true,
        dailyCap: true,
        sentToday: true,
        healthScore: true,
        isWarmupDone: true,
        lastError: true,
        // Never expose encryptedSecret
      },
    })
    return inboxes
  })

  app.post('/api/inboxes', async (req, reply) => {
    const body = CreateInboxSchema.parse(req.body)

    // Guard: never use primary domain
    if (body.domain === config.primaryDomain || body.email.endsWith(`@${config.primaryDomain}`)) {
      return reply.code(400).send({
        error: `Cannot add ${config.primaryDomain} as a sending inbox. Use burner/secondary domains only.`,
      })
    }

    const encryptedSecret = await encrypt(body.password)
    const { password: _, ...rest } = body

    const problem = await mailerService.testLogin(body)
    if (problem) return reply.code(400).send({ error: problem, message: problem })

    const inbox = await prisma.inbox.create({
      data: { ...rest, encryptedSecret },
    })

    if (inbox.isWarmupDone) await scheduleInboxPolling(inbox.id)

    const { encryptedSecret: __, ...safeInbox } = inbox
    return reply.code(201).send(safeInbox)
  })

  app.patch<{ Params: { id: string } }>('/api/inboxes/:id', async (req, reply) => {
    const { id } = req.params
    const body = UpdateInboxSchema.parse(req.body)

    const inbox = await prisma.inbox.update({ where: { id }, data: body })

    if (body.isWarmupDone === true) await scheduleInboxPolling(id)
    if (body.isWarmupDone === false) await unscheduleInboxPolling(id)

    const { encryptedSecret: _, ...safeInbox } = inbox
    return safeInbox
  })

  app.delete<{ Params: { id: string } }>('/api/inboxes/:id', async (req, reply) => {
    await unscheduleInboxPolling(req.params.id)
    await prisma.inbox.delete({ where: { id: req.params.id } })
    return reply.code(204).send()
  })

  // Reset daily counters (call via cron at midnight)
  app.post('/api/inboxes/reset-daily', async () => {
    await prisma.inbox.updateMany({ data: { sentToday: 0 } })
    return { success: true }
  })
}
