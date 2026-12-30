import axios from 'axios'
import { logger } from '../../lib/logger'
import { LeadSource, RawLead, sanitizeKeyword } from './types'

const NOMINATIM = 'https://nominatim.openstreetmap.org/search'
const OVERPASS = 'https://overpass-api.de/api/interpreter'

// Both services ask for an identifying User-Agent and will block generic ones
const UA = 'LeadFlow-Outreach/1.0 (self-hosted lead research)'

interface OsmElement {
  tags?: Record<string, string>
}

type BBox = [south: string, north: string, west: string, east: string]

const bboxCache = new Map<string, BBox | null>()

// Words that describe how someone searches, not what a business is called
const STOPWORDS = new Set([
  'near', 'me', 'in', 'the', 'best', 'top', 'local', 'and', 'for', 'of', 'my', 'your',
  'around', 'good', 'affordable', 'cheap', 'service', 'services', 'company', 'companies',
  'business', 'businesses', 'find', 'list', 'with',
])

/**
 * Overpass matches the pattern against a single tag value, so a whole phrase
 * like "dentists near me" matches nothing. Turn it into an alternation of the
 * meaningful words instead.
 */
function toTagPattern(query: string, location: string): string {
  const locWords = new Set(location.toLowerCase().split(/[\s,]+/).filter(Boolean))

  const words = query
    .toLowerCase()
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}]/gu, ''))
    .filter((w) => w.length > 2 && !STOPWORDS.has(w) && !locWords.has(w))
    // crude singular: "clinics" -> "clinic", so the plural query still matches
    .map((w) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w))

  return [...new Set(words)].join('|')
}

async function geocode(location: string): Promise<BBox | null> {
  const key = location.toLowerCase().trim()
  const cached = bboxCache.get(key)
  if (cached !== undefined) return cached

  try {
    const res = await axios.get(NOMINATIM, {
      params: { q: location, format: 'json', limit: 1 },
      headers: { 'User-Agent': UA },
      timeout: 15000,
    })
    const hit = res.data?.[0]
    // Nominatim returns [south, north, west, east] as strings
    const box: BBox | null = hit?.boundingbox ?? null
    bboxCache.set(key, box)
    return box
  } catch (err) {
    logger.warn({ location, err: (err as Error).message }, 'Nominatim geocode failed')
    return null
  }
}

function toLead(tags: Record<string, string>): RawLead | null {
  const name = tags.name?.trim()
  if (!name) return null

  const address = [tags['addr:housenumber'], tags['addr:street'], tags['addr:city']]
    .filter(Boolean)
    .join(' ')

  return {
    name,
    website: tags.website ?? tags['contact:website'] ?? undefined,
    phone: tags.phone ?? tags['contact:phone'] ?? undefined,
    email: tags.email ?? tags['contact:email'] ?? undefined,
    address: address || undefined,
  }
}

export class OsmLeadSource implements LeadSource {
  readonly name = 'openstreetmap'

  isConfigured(): boolean {
    return true // public endpoints, no key
  }

  async search(query: string, location: string, limit: number): Promise<RawLead[]> {
    if (!location) return [] // a map search needs a real place

    const keyword = toTagPattern(sanitizeKeyword(query), location)
    if (!keyword) return []

    const box = await geocode(location)
    if (!box) {
      logger.warn({ location }, 'Could not resolve location — skipping OSM search')
      return []
    }

    const [south, north, west, east] = box
    const bbox = `${south},${west},${north},${east}`
    // Match the keyword against the name and the usual business classification tags
    const ql = `[out:json][timeout:60];
(
  nwr["name"~"${keyword}",i](${bbox});
  nwr["amenity"~"${keyword}",i](${bbox});
  nwr["shop"~"${keyword}",i](${bbox});
  nwr["office"~"${keyword}",i](${bbox});
  nwr["craft"~"${keyword}",i](${bbox});
  nwr["healthcare"~"${keyword}",i](${bbox});
);
out center ${Math.min(limit * 3, 200)};`

    try {
      const res = await axios.post(OVERPASS, ql, {
        headers: { 'Content-Type': 'text/plain', 'User-Agent': UA },
        timeout: 90000,
      })

      const elements = (res.data?.elements ?? []) as OsmElement[]
      const seen = new Set<string>()
      const leads: RawLead[] = []

      for (const el of elements) {
        if (!el.tags) continue
        const lead = toLead(el.tags)
        if (!lead) continue

        const key = (lead.website ?? lead.name).toLowerCase()
        if (seen.has(key)) continue
        seen.add(key)

        leads.push(lead)
        if (leads.length >= limit) break
      }

      logger.info({ query: keyword, location, found: leads.length }, 'OSM search complete')
      return leads
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined
      if (status === 429) logger.warn('Overpass rate limit hit — back off and retry later')
      logger.warn({ query: keyword, status, err: (err as Error).message }, 'Overpass search failed')
      return []
    }
  }
}

export const osmLeadSource = new OsmLeadSource()
