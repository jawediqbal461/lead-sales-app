import { logger } from '../../lib/logger'
import { LeadSource, RawLead } from './types'
import { osmLeadSource } from './osm'
import { searxngLeadSource } from './searxng'

export { RawLead, LeadSource } from './types'

/**
 * Local trades live in OpenStreetMap; agencies, creators and online stores
 * do not, so those campaign types go to search instead.
 */
function orderFor(campaignType: string | undefined): LeadSource[] {
  return campaignType === 'direct_outreach'
    ? [osmLeadSource, searxngLeadSource]
    : [searxngLeadSource, osmLeadSource]
}

export async function findLeads(
  query: string,
  location: string,
  limit: number,
  campaignType?: string
): Promise<RawLead[]> {
  const place = /^global$/i.test(location.trim()) ? '' : location.trim()

  const sources = orderFor(campaignType).filter((s) => s.isConfigured())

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
