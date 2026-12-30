import 'dotenv/config'

function required(key: string): string {
  const val = process.env[key]
  if (!val) throw new Error(`Missing required env var: ${key}`)
  return val
}

function optional(key: string, fallback: string): string {
  return process.env[key] ?? fallback
}

export const config = {
  port: parseInt(optional('PORT', '3001'), 10),
  nodeEnv: optional('NODE_ENV', 'development'),

  databaseUrl: required('DATABASE_URL'),
  redisUrl: optional('REDIS_URL', 'redis://localhost:6379'),

  encryptionKey: required('ENCRYPTION_KEY'),

  geminiApiKey: optional('GEMINI_API_KEY', ''),
  geminiModel: optional('GEMINI_MODEL', 'gemini-3.5-flash-lite'),
  groqApiKey: optional('GROQ_API_KEY', ''),
  // Self-hosted SearXNG instance used for search-based lead discovery
  searxngUrl: optional('SEARXNG_URL', ''),
  millionVerifierApiKey: optional('MILLION_VERIFIER_API_KEY', ''),

  telegramBotToken: optional('TELEGRAM_BOT_TOKEN', ''),
  telegramChatId: optional('TELEGRAM_CHAT_ID', ''),
  dashboardUrl: optional('DASHBOARD_URL', 'http://localhost:5173'),

  calcomWebhookSecret: optional('CALCOM_WEBHOOK_SECRET', ''),
  paddleWebhookSecret: optional('PADDLE_WEBHOOK_SECRET', ''),
  stripeWebhookSecret: optional('STRIPE_WEBHOOK_SECRET', ''),

  primaryDomain: optional('PRIMARY_DOMAIN', 'yoursaas.com'),
  // No fallback: a default here would let anyone forge an admin token
  jwtSecret: required('JWT_SECRET'),

  imapPollIntervalMs: parseInt(optional('IMAP_POLL_INTERVAL_MS', '120000'), 10),
  sendJitterMinMs: parseInt(optional('SEND_JITTER_MIN_MS', '180000'), 10),
  sendJitterMaxMs: parseInt(optional('SEND_JITTER_MAX_MS', '480000'), 10),

  step2DelayDays: parseInt(optional('STEP2_DELAY_DAYS', '3'), 10),
  step3DelayDays: parseInt(optional('STEP3_DELAY_DAYS', '7'), 10),
}
