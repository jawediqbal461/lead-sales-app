import axios from 'axios'
import { config } from '../../config'
import { logger } from '../../lib/logger'
import { RawLead, sanitizeKeyword } from './types'

interface SearxResult {
  url?: string
  title?: string
  content?: string
}

const YOUTUBE_VIDEO = /youtube\.com\/watch\?v=|youtu\.be\//i
// Profile pages only: a post or reel URL does not name the account
const PROFILE: [RegExp, (handle: string) => string][] = [
  [/^https?:\/\/(?:www\.)?instagram\.com\/(?!p\/|reel\/|reels\/|explore\/|stories\/|popular\/)([\w.]{2,30})\/?(?:\?.*)?$/i, (h) => `https://www.instagram.com/${h}`],
  [/^https?:\/\/(?:www\.)?tiktok\.com\/@([\w.]{2,30})\/?(?:\?.*)?$/i, (h) => `https://www.tiktok.com/@${h}`],
]

async function search(q: string, categories: string): Promise<SearxResult[]> {
  try {
    const res = await axios.get(`${config.searxngUrl.replace(/\/$/, '')}/search`, {
      params: { q, format: 'json', categories },
      timeout: 30000,
    })
    return (res.data?.results ?? []) as SearxResult[]
  } catch (err) {
    logger.warn({ q, err: (err as Error).message }, 'Creator search failed')
    return []
  }
}

/** YouTube's public oEmbed endpoint names the channel behind a video, with no key. */
async function channelOf(videoUrl: string): Promise<{ name: string; url: string } | null> {
  try {
    const res = await axios.get('https://www.youtube.com/oembed', { params: { url: videoUrl, format: 'json' }, timeout: 10000 })
    const { author_name: name, author_url: url } = res.data as { author_name?: string; author_url?: string }
    return name && url ? { name, url } : null
  } catch {
    return null
  }
}

/** Creators, not companies: YouTube channels first, then Instagram and TikTok profiles. */
export async function findCreators(query: string, limit: number): Promise<RawLead[]> {
  const keyword = sanitizeKeyword(query)
  if (!keyword || !config.searxngUrl) return []

  const found = new Map<string, RawLead>()
  const full = () => found.size >= limit

  for (const video of await search(keyword, 'videos')) {
    if (full()) break
    if (!video.url || !YOUTUBE_VIDEO.test(video.url)) continue
    const channel = await channelOf(video.url)
    if (!channel || found.has(channel.url.toLowerCase())) continue
    found.set(channel.url.toLowerCase(), {
      name: channel.name,
      website: channel.url,
      context: `YouTube channel "${channel.name}". Video: ${video.title ?? ''}. ${video.content ?? ''}`.slice(0, 600),
    })
  }

  for (const site of ['instagram.com', 'tiktok.com']) {
    if (full()) break
    for (const r of await search(`site:${site} ${keyword}`, 'general')) {
      if (full()) break
      for (const [pattern, canonical] of PROFILE) {
        const handle = r.url ? pattern.exec(r.url)?.[1] : undefined
        if (!handle) continue
        const url = canonical(handle)
        found.set(url.toLowerCase(), {
          name: r.title?.split(/[(|•·]| - /)[0]?.trim().slice(0, 100) || handle,
          website: url,
          instagram: url.includes('instagram.com') ? url : undefined,
          context: `${r.title ?? ''}. ${r.content ?? ''}`.slice(0, 600),
        })
      }
    }
  }

  logger.info({ q: keyword, found: found.size }, 'Creator search complete')
  return [...found.values()]
}
