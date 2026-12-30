import * as cheerio from 'cheerio'
import axios from 'axios'
import { logger } from '../lib/logger'
import { extractSocials, SocialProfiles } from './social'

const EMAIL_REGEX = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g
const IGNORE_DOMAINS = ['example.com', 'sentry.io', 'w3.org', 'schema.org', 'google.com']

// Form placeholders and sample text that look like addresses
const PLACEHOLDER = /^(you|your|yourname|name|firstname|john\.?doe|jane\.?doe|user|username|email)@|@(example\.|company\.com|domain\.com|yourdomain|yoursite|yourcompany|email\.com|website\.com|test\.com|mail\.com$)|\.(example|test|invalid|local)$/i

export interface ScrapedData {
  context: string
  emails: string[]
  title?: string
  socials: SocialProfiles
}

export class ScraperService {
  async scrapeWebsite(url: string): Promise<ScrapedData> {
    if (!url) return { context: '', emails: [], socials: {} }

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
        .filter((e) => !/\.(png|jpe?g|gif|svg|webp)$/i.test(e) && !PLACEHOLDER.test(e))

      // The company's own domain beats an agency or plugin address found in the page source
      const host = new URL(normalizedUrl).hostname.replace(/^www\./, '')
      const ownFirst = (e: string) => (e.toLowerCase().endsWith(`@${host}`) ? 0 : 1)
      const emails = [...new Set(allEmails)].sort((a, b) => ownFirst(a) - ownFirst(b)).slice(0, 5)

      logger.debug({ url, emailsFound: emails.length }, 'Scraped website')
      return { context, emails, title, socials: extractSocials(html) }
    } catch (err) {
      const message = (err as Error).message
      logger.warn({ url, err: message }, 'Scrape failed')
      return { context: `Website at ${url} — scrape failed: ${message}`, emails: [], socials: {} }
    }
  }

  async scrapeYouTubeChannel(url: string): Promise<ScrapedData> {
    try {
      const { data } = await axios.get(url, { timeout: 15000, headers: { 'Accept-Language': 'en' } })
      const raw = /"channelMetadataRenderer":\{"title":"(?:[^"\\]|\\.)*","description":"((?:[^"\\]|\\.)*)"/.exec(data as string)?.[1]
      const description = raw ? (JSON.parse(`"${raw}"`) as string) : ''
      const emails = (description.match(EMAIL_REGEX) ?? []).filter((e) => !PLACEHOLDER.test(e))
      // Descriptions usually give social links without "https://"
      const linked = description.replace(/(^|[\s:(])(?:www\.)?(instagram|facebook)\.com\//gi, '$1https://www.$2.com/')
      return { context: description.slice(0, 1500), emails: [...new Set(emails)].slice(0, 3), socials: extractSocials(linked) }
    } catch (err) {
      logger.warn({ url, err: (err as Error).message }, 'Channel lookup failed')
      return { context: '', emails: [], socials: {} }
    }
  }

  async scrapeContactPage(baseUrl: string): Promise<{ emails: string[]; socials: SocialProfiles }> {
    const contactPaths = ['/contact', '/contact-us', '/about', '/about-us']
    const allEmails: string[] = []
    let socials: SocialProfiles = {}

    for (const path of contactPaths) {
      try {
        const url = new URL(path, baseUrl).toString()
        const page = await this.scrapeWebsite(url)
        allEmails.push(...page.emails)
        socials = { ...page.socials, ...socials }
        if (allEmails.length > 0) break
      } catch {
        // skip
      }
    }
    return { emails: [...new Set(allEmails)], socials }
  }
}

export const scraperService = new ScraperService()
