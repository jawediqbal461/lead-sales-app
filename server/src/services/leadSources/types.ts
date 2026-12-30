export interface RawLead {
  name: string
  website?: string
  phone?: string
  email?: string
  address?: string
  /** Text to judge the lead by when there is no company site to crawl */
  context?: string
  instagram?: string
}

export interface LeadSource {
  readonly name: string
  isConfigured(): boolean
  search(query: string, location: string, limit: number): Promise<RawLead[]>
}

/** Overpass QL and URLs are both injection targets, so keep only plain words. */
export function sanitizeKeyword(raw: string): string {
  return raw
    .replace(/[^\p{L}\p{N}\s&'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
}

/** example.com and www.example.com/pricing are the same company. */
export function registrableDomain(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    return null
  }
}
