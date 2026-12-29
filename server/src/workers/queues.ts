import { Queue } from 'bullmq'
import { redis } from '../lib/redis'

const defaultJobOptions = {
  attempts: 3,
  backoff: { type: 'exponential' as const, delay: 5000 },
  removeOnComplete: { count: 100 },
  removeOnFail: { count: 50 },
}

export const scrapeQueue = new Queue('scrape', { connection: redis, defaultJobOptions })
export const enrichQueue = new Queue('enrich', { connection: redis, defaultJobOptions })
export const verifyQueue = new Queue('verify', { connection: redis, defaultJobOptions })
export const aiCopyQueue = new Queue('ai-copy', { connection: redis, defaultJobOptions })
export const sendQueue = new Queue('send', { connection: redis, defaultJobOptions })
export const imapPollQueue = new Queue('imap-poll', { connection: redis, defaultJobOptions })
