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
      throw new Error(
        'OUTSCRAPER_API_KEY is not configured — cannot find real leads. ' +
          'Set it in the server environment, or no lead source is available.'
      )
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

}

export const outscraperService = new OutscraperService()
