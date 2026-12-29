import axios from 'axios'
import { config } from '../config'
import { logger } from '../lib/logger'

export interface OutscraperPlace {
  name: string
  website?: string
  phone?: string
  email?: string
  full_address?: string
}

export class OutscraperService {
  private readonly apiKey: string
  private readonly baseUrl = 'https://api.app.outscraper.com'

  constructor() {
    this.apiKey = config.outscraperApiKey
  }

  async searchPlaces(query: string, location: string, limit = 50): Promise<OutscraperPlace[]> {
    if (!this.apiKey) {
      logger.warn('OUTSCRAPER_API_KEY not set — returning mock data')
      return this.mockPlaces(query, location, limit)
    }

    try {
      const response = await axios.get(`${this.baseUrl}/maps/search-v3`, {
        params: {
          query: `${query} in ${location}`,
          limit,
          async: false,
          language: 'en',
          region: 'us',
        },
        headers: { 'X-API-KEY': this.apiKey },
        timeout: 30000,
      })

      const data = response.data?.data?.[0] ?? []
      return data.map((item: Record<string, unknown>) => ({
        name: item.name as string ?? '',
        website: item.site as string ?? undefined,
        phone: item.phone as string ?? undefined,
        email: item.email_1 as string ?? undefined,
        full_address: item.full_address as string ?? undefined,
      }))
    } catch (err) {
      logger.error({ err }, 'Outscraper API error')
      throw new Error(`Outscraper search failed: ${(err as Error).message}`)
    }
  }

  private mockPlaces(query: string, location: string, limit: number): OutscraperPlace[] {
    const names = [
      `${query} Business 1`, `${query} Co.`, `Top ${query} ${location}`,
      `Best ${query}`, `${query} Experts`, `${query} Pro Services`,
      `${query} Hub`, `${query} Solutions`, `${query} Plus`, `Premier ${query}`,
    ]
    return names.slice(0, Math.min(limit, names.length)).map((name, i) => ({
      name,
      website: `https://${name.toLowerCase().replace(/\s+/g, '-')}.com`,
      phone: `+1-555-${String(1000 + i).padStart(4, '0')}`,
      email: `info@${name.toLowerCase().replace(/\s+/g, '-')}.com`,
    }))
  }
}

export const outscraperService = new OutscraperService()
