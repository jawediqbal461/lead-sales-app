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
export const aiCopyQueue = new Queue('ai-copy', {
  connection: redis,
  // Long backoff so a provider rate limit has time to clear
  defaultJobOptions: { ...defaultJobOptions, attempts: 6, backoff: { type: 'exponential' as const, delay: 60_000 } },
})
export const sendQueue = new Queue('send', { connection: redis, defaultJobOptions })
export const qualifyQueue = new Queue('qualify', { connection: redis })

/** One pending scoring run per campaign; the delay lets enrichment finish a batch first. */
export async function queueQualify(campaignId: string, delay = 45_000): Promise<void> {
  await qualifyQueue.add('qualify', { campaignId }, {
    jobId: `qualify-${campaignId}`, delay, attempts: 5,
    backoff: { type: 'exponential', delay: 30_000 }, removeOnComplete: true, removeOnFail: true,
  })
}

export const dailyResetQueue = new Queue('daily-reset', { connection: redis })

export const imapPollQueue = new Queue('imap-poll', { connection: redis, defaultJobOptions })
