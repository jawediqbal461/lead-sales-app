import { logger } from '../../lib/logger'
import { LeadSource, RawLead } from './types'
import { osmLeadSource } from './osm'
import { searxngLeadSource } from './searxng'

export { RawLead, LeadSource } from './types'

// Search first: it finds agencies and online businesses, which maps do not list
const SOURCES: LeadSource[] = [searxngLeadSource, osmLeadSource]

export async function findLeads(
  query: string,
  location: string,
  limit: number
): Promise<RawLead[]> {
  const place = /^global$/i.test(location.trim()) ? '' : location.trim()

  const sources = SOURCES.filter((s) => s.isConfigured())

  if (sources.length === 0) {
    throw new Error('No lead source is configured. Set SEARXNG_URL to enable search-based discovery.')
  }

  for (const source of sources) {
    const leads = await source.search(query, place, limit)
    if (leads.length > 0) return leads
    logger.info({ source: source.name, query }, 'Source returned nothing — trying next')
  }

  return []
}
