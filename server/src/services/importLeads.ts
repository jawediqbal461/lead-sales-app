import { z } from 'zod'
import { prisma } from '../lib/prisma'
import { enrichQueue, verifyQueue, queueQualify } from '../workers/queues'
import { extractSocials } from './social'

const text = z.string().trim().max(500).optional()

export const ImportSchema = z.object({
  campaignId: z.string().min(1),
  leads: z
    .array(z.object({ name: text, email: text, website: text, phone: text, instagram: text, facebook: text, type: text, notes: text }))
    .min(1)
    .max(2000),
})

const link = (value: string | undefined, base: string): string | undefined => {
  if (!value) return undefined
  if (/^https?:\/\//i.test(value)) return value
  // "@handle" and "handle" are how people usually write these
  return value.includes('.com') ? `https://${value}` : base + value.replace(/^@/, '')
}

export async function importLeads({ campaignId, leads }: z.infer<typeof ImportSchema>) {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } })
  if (!campaign) return null

  const existing = await prisma.lead.findMany({ where: { campaignId }, select: { email: true, website: true, instagramUrl: true } })
  const seen = new Set(existing.flatMap((l) => [l.email, l.website, l.instagramUrl]).filter(Boolean).map((v) => v!.toLowerCase()))

  let added = 0
  const problems: string[] = []
  for (const [index, row] of leads.entries()) {
    const email = row.email?.toLowerCase() || undefined
    const website = row.website ? (/^https?:\/\//i.test(row.website) ? row.website : `https://${row.website}`) : undefined
    const instagram = link(row.instagram, 'https://www.instagram.com/')
    const facebook = link(row.facebook, 'https://www.facebook.com/')
    const fail = (why: string) => problems.push(`Row ${index + 1}: ${why}`)

    if (email && !z.string().email().safeParse(email).success) { fail(`"${email}" is not a valid email`); continue }
    if (!email && !website && !instagram && !facebook) { fail('needs an email, website, Instagram or Facebook'); continue }
    const keys = [email, website, instagram].filter(Boolean).map((v) => v!.toLowerCase())
    if (keys.some((k) => seen.has(k))) { fail('already in this campaign'); continue }
    keys.forEach((k) => seen.add(k))

    const lead = await prisma.lead.create({
      data: {
        campaignId,
        businessName: row.name || email || website || instagram || facebook!,
        email,
        website,
        phone: row.phone || undefined,
        instagramUrl: instagram ?? extractSocials(website ?? '').instagram,
        facebookUrl: facebook ?? extractSocials(website ?? '').facebook,
        leadType: row.type?.toLowerCase().replace(/\s+/g, '_') || undefined,
        scrapedContext: row.notes || undefined,
      },
    })
    added++

    if (website) await enrichQueue.add('enrich', { leadId: lead.id })
    else if (email) await verifyQueue.add('verify', { leadId: lead.id })
  }

  if (added) await queueQualify(campaignId)
  return { added, skipped: leads.length - added, problems: problems.slice(0, 20) }
}
