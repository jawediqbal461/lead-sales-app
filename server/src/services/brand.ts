import { z } from 'zod'
import { prisma } from '../lib/prisma'

const link = z.string().trim().max(300).regex(/^(https?:\/\/\S+)?$/i, 'Links must start with https://')

export const BrandSchema = z.object({
  senderName: z.string().trim().min(1).max(80),
  productName: z.string().trim().min(1).max(80),
  logoUrl: link,
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  websiteUrl: link,
  signupUrl: link,
  pricingUrl: link,
  affiliateUrl: link,
  bookingUrl: link,
  postalAddress: z.string().trim().max(200),
  coldStyle: z.enum(['plain', 'branded']),
  knowledge: z.string().trim().max(4000),
})
export type Brand = z.infer<typeof BrandSchema>

// Facts taken from fluxnpro.com's home, pricing and affiliate pages; editable in the app
export const DEFAULT_BRAND: Brand = {
  senderName: 'Flux N Pro Team',
  productName: 'Flux N Pro',
  logoUrl: 'https://outreach.meriweb.net/brand/fluxnpro-logo.png',
  brandColor: '#6c63ff',
  websiteUrl: 'https://fluxnpro.com',
  signupUrl: 'https://fluxnpro.com/register',
  pricingUrl: 'https://fluxnpro.com/pricing',
  affiliateUrl: 'https://fluxnpro.com/affiliate-program',
  bookingUrl: '',
  postalAddress: '',
  coldStyle: 'plain',
  knowledge: `Flux N Pro is an all-in-one SEO and content platform: keyword research, site audits, AI writing, WordPress publishing and social scheduling in one dashboard.
Plans: Free $0 (no credit card, starts with 7 days of Pro, then 5 AI articles a month and 4 social accounts). Pro $29/month. Agency $79/month. Enterprise $199/month. Yearly billing saves 20%. Paid plans have a 14-day money-back guarantee. Cancel anytime.
Affiliate program: free to join. Create a free account and apply from the account menu; most applications are reviewed within a day or two. Affiliates earn 20% of what each referred customer pays, every billing cycle, for that customer's first 12 months. 30-day cookie.`,
}

export async function getBrand(): Promise<Brand> {
  const row = await prisma.brandSettings.findUnique({ where: { id: 'default' } })
  return { ...DEFAULT_BRAND, ...((row?.data as Partial<Brand> | undefined) ?? {}) }
}

export async function saveBrand(brand: Brand): Promise<Brand> {
  await prisma.brandSettings.upsert({ where: { id: 'default' }, create: { id: 'default', data: brand }, update: { data: brand } })
  return brand
}
