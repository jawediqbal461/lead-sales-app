import axios from 'axios'
import { promises as dns } from 'dns'
import { config } from '../config'
import { logger } from '../lib/logger'
import { EmailStatus } from '@prisma/client'

export class VerifierService {
  async verify(email: string): Promise<EmailStatus> {
    if (!email || !email.includes('@')) return EmailStatus.INVALID

    if (!config.millionVerifierApiKey) {
      logger.warn('MILLION_VERIFIER_API_KEY not set — using heuristic verification')
      return this.checkLocally(email)
    }

    try {
      const response = await axios.get('https://api.millionverifier.com/api/v3/', {
        params: { api: config.millionVerifierApiKey, email },
        timeout: 10000,
      })
      const result = response.data?.result as string
      switch (result) {
        case 'ok': return EmailStatus.VALID
        case 'catch_all':
        case 'unknown': return EmailStatus.RISKY
        case 'invalid':
        case 'disposable':
        default: return EmailStatus.INVALID
      }
    } catch (err) {
      logger.warn({ err: (err as Error).message, email }, 'MillionVerifier API error — using heuristic')
      return this.heuristicVerify(email)
    }
  }

  async verifyBatch(emails: string[]): Promise<Map<string, EmailStatus>> {
    const results = new Map<string, EmailStatus>()
    // Batch with concurrency limit
    const CONCURRENCY = 3
    for (let i = 0; i < emails.length; i += CONCURRENCY) {
      const batch = emails.slice(i, i + CONCURRENCY)
      const verified = await Promise.all(batch.map((e) => this.verify(e)))
      batch.forEach((email, idx) => results.set(email, verified[idx]))
      await new Promise((r) => setTimeout(r, 500)) // rate limiting
    }
    return results
  }

  /** Free check: a domain with no mail server cannot receive anything. */
  private async checkLocally(email: string): Promise<EmailStatus> {
    const domain = email.split('@')[1]?.toLowerCase() ?? ''
    if (/\.(example|test|invalid|local)$|^example\./.test(domain)) return EmailStatus.INVALID
    try {
      if ((await dns.resolveMx(domain)).length === 0) return EmailStatus.INVALID
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'ENOTFOUND' || code === 'ENODATA') return EmailStatus.INVALID
    }
    return this.heuristicVerify(email)
  }

  private heuristicVerify(email: string): EmailStatus {
    const [local, domain] = email.split('@')
    if (!domain || !local) return EmailStatus.INVALID

    const noreplyPatterns = ['noreply', 'no-reply', 'donotreply', 'notifications', 'mailer-daemon']
    if (noreplyPatterns.some((p) => local.toLowerCase().includes(p))) return EmailStatus.INVALID

    const disposableDomains = ['tempmail.com', 'guerrillamail.com', 'mailinator.com', 'throwaway.email']
    if (disposableDomains.includes(domain.toLowerCase())) return EmailStatus.INVALID

    // Generic mailboxes are risky
    const riskyPatterns = ['info', 'contact', 'hello', 'admin', 'support', 'sales']
    if (riskyPatterns.includes(local.toLowerCase())) return EmailStatus.RISKY

    return EmailStatus.VALID
  }
}

export const verifierService = new VerifierService()
