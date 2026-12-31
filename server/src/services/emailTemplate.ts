import type { Brand } from './brand'

export type EmailStyle = 'plain' | 'branded'
export interface Cta { label: string; url: string }

const OPT_OUT = 'Not relevant? Just reply "no" and we will not email again.'
const SIGN_OFF = /^(best( regards| wishes)?|thanks( again| so much)?|thank you|(kind |warm )?regards|cheers|sincerely)\s*[,.!]?$/i

/** The template adds its own signature, so drop one the writer (or AI) already put there. */
function withoutSignOff(body: string): string {
  const lines = body.trim().split('\n')
  for (let i = lines.length - 1; i > 0 && i >= lines.length - 4; i--) {
    if (SIGN_OFF.test(lines[i].trim())) return lines.slice(0, i).join('\n').trim()
  }
  return body.trim()
}

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function paragraphs(text: string, color: string): string {
  return text
    .split(/\n\s*\n/)
    .map((p) => {
      const html = escape(p.trim())
        .replace(/https?:\/\/[^\s<]*[^\s<.,;:!?)\]]/g, (url) => `<a href="${url}" style="color:${color}">${url.replace(/^https?:\/\//, '')}</a>`)
        .replace(/\n/g, '<br>')
      return `<p style="margin:0 0 14px">${html}</p>`
    })
    .join('')
}

export function ctaFor(brand: Brand, campaignType: string, intent?: string): Cta | undefined {
  const pick = (label: string, url: string) => (url ? { label, url } : undefined)
  if (campaignType === 'influencer' || campaignType === 'affiliate') return pick('Join the affiliate program', brand.affiliateUrl)
  if (intent === 'PRICE_QUERY') return pick('See plans and pricing', brand.pricingUrl)
  if (intent === 'INTERESTED' && brand.bookingUrl) return pick('Book a call', brand.bookingUrl)
  return pick('Start free', brand.signupUrl)
}

export function renderEmail(input: { body: string; brand: Brand; style: EmailStyle; optOut: boolean; cta?: Cta }): { html: string; text: string } {
  const { brand, style, optOut, cta } = input
  const color = /^#[0-9a-fA-F]{6}$/.test(brand.brandColor) ? brand.brandColor : '#6c63ff'
  const body = withoutSignOff(input.body.replace(/\r\n/g, '\n'))
  const footer = [optOut ? OPT_OUT : '', brand.postalAddress].filter(Boolean)
  const site = brand.websiteUrl.replace(/^https?:\/\//, '').replace(/\/$/, '')

  const text = [
    body,
    style === 'branded' && cta ? `${cta.label}: ${cta.url}` : '',
    ['Best regards,', brand.senderName, brand.websiteUrl].filter(Boolean).join('\n'),
    footer.join('\n'),
  ].filter(Boolean).join('\n\n')

  const signature = `<p style="margin:18px 0 0">Best regards,<br><strong>${escape(brand.senderName)}</strong>${brand.websiteUrl ? `<br><a href="${escape(brand.websiteUrl)}" style="color:${color}">${escape(site)}</a>` : ''}</p>`
  const small = footer.map((line) => `<div>${escape(line)}</div>`).join('')
  const font = "font-family:Arial,Helvetica,sans-serif;color:#1f2937;font-size:15px;line-height:1.6"

  if (style === 'plain') {
    const html = `<div style="${font};max-width:600px">${paragraphs(body, color)}${signature}${small ? `<div style="margin-top:22px;font-size:12px;color:#9ca3af">${small}</div>` : ''}</div>`
    return { html, text }
  }

  const header = `${brand.logoUrl ? `<img src="${escape(brand.logoUrl)}" width="36" height="36" alt="" style="vertical-align:middle;border-radius:8px;margin-right:10px">` : ''}<span style="vertical-align:middle;font-size:18px;font-weight:bold;color:#111827">${escape(brand.productName)}</span>`
  const button = cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 4px"><tr><td style="background:${color};border-radius:8px"><a href="${escape(cta.url)}" style="display:inline-block;padding:12px 24px;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none">${escape(cta.label)}</a></td></tr></table>`
    : ''
  const links = ([['Website', brand.websiteUrl], ['Pricing', brand.pricingUrl], ['Affiliate program', brand.affiliateUrl]] as const)
    .filter(([, url]) => url)
    .map(([label, url]) => `<a href="${escape(url)}" style="color:#6b7280">${label}</a>`)
    .join(' &nbsp;&middot;&nbsp; ')

  const html = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f7;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;border-top:4px solid ${color};${font};text-align:left">
<tr><td style="padding:22px 28px 0">${header}</td></tr>
<tr><td style="padding:22px 28px 26px">${paragraphs(body, color)}${button}${signature}</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e5e7eb;font-size:12px;color:#9ca3af">${links ? `<div style="margin-bottom:6px">${links}</div>` : ''}${small}</td></tr>
</table></td></tr></table>`
  return { html, text }
}
