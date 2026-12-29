import * as cheerio from 'cheerio'
import axios from 'axios'
import { logger } from '../lib/logger'

const EMAIL_REGEX = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g
const IGNORE_DOMAINS = ['example.com', 'sentry.io', 'w3.org', 'schema.org', 'google.com']

export interface ScrapedData {
  context: string
  emails: string[]
  title?: string
}

export class ScraperService {
  async scrapeWebsite(url: string): Promise<ScrapedData> {
    if (!url) return { context: '', emails: [] }

    const normalizedUrl = url.startsWith('http') ? url : `https://${url}`

    try {
      const response = await axios.get(normalizedUrl, {
        timeout: 10000,
        maxRedirects: 3,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; Outreach-Bot/1.0; +https://outreach.example.com/bot)',
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        validateStatus: (status) => status < 500,
      })

      const html = response.data as string
      const $ = cheerio.load(html)

      // Remove script/style noise
      $('script, style, nav, footer, .cookie-banner, #cookie-notice').remove()

      const title = $('title').text().trim() || $('h1').first().text().trim()

      // Extract meaningful text from key sections
      const sections = ['main', 'article', '.about', '#about', '.hero', '.services', '.content', 'body']
      let context = ''
      for (const sel of sections) {
        const text = $(sel).text().replace(/\s+/g, ' ').trim()
        if (text.length > 100) {
          context = text.slice(0, 2000)
          break
        }
      }
      if (!context) {
        context = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 2000)
      }

      // Extract emails from full HTML (not just visible text)
      const allEmails = (html.match(EMAIL_REGEX) ?? [])
        .filter((e) => !IGNORE_DOMAINS.some((d) => e.includes(d)))
        .filter((e) => !e.includes('.png') && !e.includes('.jpg'))

      const emails = [...new Set(allEmails)].slice(0, 5)

      logger.debug({ url, emailsFound: emails.length }, 'Scraped website')
      return { context, emails, title }
    } catch (err) {
      const message = (err as Error).message
      logger.warn({ url, err: message }, 'Scrape failed')
      return { context: `Website at ${url} — scrape failed: ${message}`, emails: [] }
    }
  }

  async scrapeContactPage(baseUrl: string): Promise<string[]> {
    const contactPaths = ['/contact', '/contact-us', '/about', '/about-us']
    const allEmails: string[] = []

    for (const path of contactPaths) {
      try {
        const url = new URL(path, baseUrl).toString()
        const { emails } = await this.scrapeWebsite(url)
        allEmails.push(...emails)
        if (allEmails.length > 0) break
      } catch {
        // skip
      }
    }
    return [...new Set(allEmails)]
  }
}

export const scraperService = new ScraperService()
