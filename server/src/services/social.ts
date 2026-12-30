export interface SocialProfiles {
  instagram?: string
  facebook?: string
}

// Path segments that are buttons, posts or site features, never a company's profile
const NOT_A_PROFILE = new Set([
  'p', 'reel', 'reels', 'explore', 'stories', 'tv', 'accounts', 'share', 'sharer', 'sharer.php',
  'share.php', 'dialog', 'plugins', 'tr', 'intent', 'login', 'policies', 'policy.php', 'privacy',
  'help', 'legal', 'about', 'groups', 'events', 'watch', 'hashtag', 'photo.php', 'story.php', 'v',
])

const LINK = /(?:https?:)?\/\/(?:www\.|m\.|web\.)?(instagram|facebook)\.com\/([^\s"'<>\\)]+)/gi

/** Reads profile links from raw HTML, which covers footer icons and JSON-LD "sameAs". */
export function extractSocials(html: string): SocialProfiles {
  const found: SocialProfiles = {}

  for (const [, site, rest] of html.replace(/\\\//g, '/').matchAll(LINK)) {
    const network = site.toLowerCase() as keyof SocialProfiles
    if (found[network]) continue

    const [path, query = ''] = rest.split('#')[0].split('?')
    const parts = path.split('/').filter(Boolean)
    const first = parts[0]?.toLowerCase()
    if (!first) continue

    let handle: string | undefined
    if (network === 'facebook' && first === 'profile.php') {
      const id = /(?:^|&)id=(\d+)/.exec(query.replace(/&amp;/g, '&'))?.[1]
      handle = id ? `profile.php?id=${id}` : undefined
    } else if (network === 'facebook' && (first === 'pages' || first === 'people')) {
      handle = parts.length >= 3 ? parts.slice(0, 3).join('/') : undefined
    } else if (!NOT_A_PROFILE.has(first) && /^[\w.\-]{2,}$/.test(parts[0])) {
      handle = parts[0]
    }

    if (handle) found[network] = `https://www.${network}.com/${handle}`
  }

  return found
}
