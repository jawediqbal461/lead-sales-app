import axios from 'axios'
import { config } from '../../config'
import { logger } from '../../lib/logger'
import { LeadSource, RawLead, registrableDomain, sanitizeKeyword } from './types'

// Results from these are never a company's own site
const NOISE_DOMAINS = new Set([
  'wikipedia.org', 'reddit.com', 'quora.com', 'medium.com', 'pinterest.com',
  'yelp.com', 'tripadvisor.com', 'glassdoor.com', 'indeed.com', 'crunchbase.com',
  'amazon.com', 'ebay.com', 'google.com', 'bing.com', 'duckduckgo.com',
  'facebook.com', 'instagram.com', 'linkedin.com', 'youtube.com', 'tiktok.com',
  'twitter.com', 'x.com', 'clutch.co', 'g2.com', 'upwork.com', 'fiverr.com',
])

interface SearxResult {
  url?: string
  title?: string
  content?: string
}

/** "Acme Digital | SEO Agency in Lahore - Home" -> "Acme Digital" */
function cleanTitle(title: string, fallback: string): string {
  const head = title.split(/\s[|\-–—:]\s/)[0]?.trim()
  return head && head.length >= 2 ? head.slice(0, 120) : fallback
}

export class SearxngLeadSource implements LeadSource {
  readonly name = 'searxng'

  isConfigured(): boolean {
    return !!config.searxngUrl
  }

  async search(query: string, location: string, limit: number): Promise<RawLead[]> {
    if (!this.isConfigured()) return []

    const keyword = sanitizeKeyword(query)
    if (!keyword) return []
    const q = location ? `${keyword} ${sanitizeKeyword(location)}` : keyword

    const seen = new Set<string>()
    const leads: RawLead[] = []

    // SearXNG pages results; there is no max_results parameter
    for (let page = 1; page <= 3 && leads.length < limit; page++) {
      let results: SearxResult[]
      try {
        const res = await axios.get(`${config.searxngUrl.replace(/\/$/, '')}/search`, {
          params: { q, format: 'json', pageno: page },
          timeout: 30000,
        })
        results = (res.data?.results ?? []) as SearxResult[]
      } catch (err) {
        logger.warn({ q, page, err: (err as Error).message }, 'SearXNG search failed')
        break
      }

      if (results.length === 0) break

      for (const r of results) {
        if (!r.url) continue
        const domain = registrableDomain(r.url)
        if (!domain) continue
        if (NOISE_DOMAINS.has(domain) || [...NOISE_DOMAINS].some((d) => domain.endsWith(`.${d}`))) continue
        // One lead per company, not per indexed page
        if (seen.has(domain)) continue
        seen.add(domain)

        leads.push({
          name: cleanTitle(r.title ?? '', domain),
          website: `https://${domain}`,
        })
        if (leads.length >= limit) break
      }
    }

    logger.info({ q, found: leads.length }, 'SearXNG search complete')
    return leads
  }
}

export const searxngLeadSource = new SearxngLeadSource()
