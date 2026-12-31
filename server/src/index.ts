import Fastify from 'fastify'
import cors from '@fastify/cors'
import { config } from './config'
import { logger } from './lib/logger'
import { healthRoutes } from './routes/health'
import { authRoutes } from './routes/auth'
import { campaignRoutes } from './routes/campaigns'
import { leadRoutes } from './routes/leads'
import { inboxRoutes } from './routes/inboxes'
import { replyRoutes } from './routes/replies'
import { webhookRoutes } from './routes/webhooks'
import { emailRoutes } from './routes/email'
import { startScrapeWorker } from './workers/scrapeWorker'
import { startEnrichWorker } from './workers/enrichWorker'
import { startVerifyWorker } from './workers/verifyWorker'
import { startAiCopyWorker } from './workers/aiCopyWorker'
import { startSendWorker } from './workers/sendWorker'
import { startImapWorker, scheduleImapPolling } from './workers/imapWorker'
import { startQualifyWorker } from './workers/qualifyWorker'
import { Worker } from 'bullmq'
import { redis } from './lib/redis'
import { mailerService } from './services/mailer'
import { dailyResetQueue } from './workers/queues'
import { initTelegramBot } from './telegram/bot'
import { authenticate } from './lib/auth'

const app = Fastify({
  logger: false, // Using pino directly
})

async function start(): Promise<void> {
  // CORS
  await app.register(cors, {
    origin: config.nodeEnv === 'development' ? true : [config.dashboardUrl],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  })

  // Raw body for webhook signature verification
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => {
    try {
      ;(req as typeof req & { rawBody: Buffer<ArrayBufferLike> }).rawBody = body as Buffer<ArrayBufferLike>
      done(null, JSON.parse(body.toString()))
    } catch (err) {
      done(err as Error, undefined)
    }
  })

  // Everything is behind auth except health, login, and signature-verified webhooks
  const PUBLIC_PATHS = new Set(['/health', '/api/auth/login'])
  app.addHook('onRequest', async (req, reply) => {
    const path = req.url.split('?')[0]
    if (req.method === 'OPTIONS' || PUBLIC_PATHS.has(path) || path.startsWith('/webhooks/')) return
    await authenticate(req, reply)
  })

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string }, req, reply) => {
    const status = err.name === 'ZodError' ? 400 : err.code === 'P2002' ? 409 : err.statusCode ?? 500
    if (status >= 500) logger.error({ url: req.url, err: err.message }, 'Request failed')

    let message = err.message
    if (err.name === 'ZodError') message = 'Some fields are missing or not valid.'
    else if (err.code === 'P2002') message = 'This already exists.'
    // Internals are only shown to the signed-in admin
    else if (status === 500 && PUBLIC_PATHS.has(req.url.split('?')[0])) message = 'Something went wrong.'
    return reply.status(status).send({ statusCode: status, error: message, message })
  })

  // Routes
  await app.register(healthRoutes)
  await app.register(authRoutes)
  await app.register(campaignRoutes)
  await app.register(leadRoutes)
  await app.register(inboxRoutes)
  await app.register(replyRoutes)
  await app.register(webhookRoutes)
  await app.register(emailRoutes)

  // Start BullMQ workers
  startScrapeWorker()
  startQualifyWorker()
  startEnrichWorker()
  startVerifyWorker()
  startAiCopyWorker()
  startSendWorker()
  startImapWorker()

  // Sending limits are per day
  new Worker('daily-reset', () => mailerService.resetDailyCounters(), { connection: redis })
  await dailyResetQueue.add('reset', {}, { repeat: { pattern: '0 0 * * *' }, removeOnComplete: true })

  // Schedule IMAP polling
  await scheduleImapPolling()

  // Telegram bot
  initTelegramBot()

  // Start server
  await app.listen({ port: config.port, host: '0.0.0.0' })
  logger.info({ port: config.port }, 'Server started')
}

start().catch((err) => {
  logger.error({ err }, 'Fatal startup error')
  process.exit(1)
})

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM received — shutting down')
  await app.close()
  process.exit(0)
})
