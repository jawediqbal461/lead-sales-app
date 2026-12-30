import { PrismaClient, CampaignStatus, EmailStatus, FunnelStage } from '@prisma/client'
import { encrypt } from '../src/lib/crypto'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

async function main() {
  const adminEmail = process.env.ADMIN_EMAIL
  const adminPass = process.env.ADMIN_PASSWORD
  if (!adminEmail || !adminPass) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD — this seed will not invent credentials')
  }

  const passwordHash = await bcrypt.hash(adminPass, 12)
  await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: { email: adminEmail, passwordHash, role: 'SUPER_ADMIN' },
  })
  console.log(`Admin user: ${adminEmail}`)

  // The demo set contains a fake inbox and fake leads. On a real install the
  // inbox would win selectHealthyInbox() and every send would fail against a
  // domain that does not exist, and the leads would bounce.
  if (process.env.SEED_DEMO !== 'true') {
    console.log('Seed complete (admin only). Pass SEED_DEMO=true for demo data.')
    return
  }

  // Demo campaign
  const campaign = await prisma.campaign.upsert({
    where: { id: 'demo-campaign-001' },
    update: {},
    create: {
      id: 'demo-campaign-001',
      name: 'Local Restaurant Outreach',
      niche: 'restaurants',
      location: 'New York, NY',
      offerPrompt: 'We help restaurants get more reservations through targeted online ads. We offer a free 30-day trial with guaranteed results or money back.',
      status: CampaignStatus.REVIEW_LEADS,
      dailyLimit: 20,
    },
  })

  // Demo inbox (using placeholder encrypted secret)
  const demoSecret = await encrypt('demo-app-password-123')
  await prisma.inbox.upsert({
    where: { email: 'outreach@demo-burner.com' },
    update: {},
    create: {
      domain: 'demo-burner.com',
      email: 'outreach@demo-burner.com',
      smtpHost: 'smtp.demo-burner.com',
      smtpPort: 587,
      imapHost: 'imap.demo-burner.com',
      imapPort: 993,
      encryptedSecret: demoSecret,
      dailyCap: 30,
      sentToday: 5,
      healthScore: 95,
      isWarmupDone: true,
    },
  })

  // Mock leads
  const leadsData = [
    { businessName: "Mario's Italian Kitchen", website: 'https://marios-italian.com', email: 'info@marios-italian.com', emailStatus: EmailStatus.VALID, funnelStage: FunnelStage.VERIFIED, scrapedContext: 'Family-owned Italian restaurant since 1985. Specializes in pasta and wood-fired pizza. Located in midtown Manhattan.' },
    { businessName: 'Sakura Sushi Bar', website: 'https://sakurasushi.nyc', email: 'contact@sakurasushi.nyc', emailStatus: EmailStatus.VALID, funnelStage: FunnelStage.VERIFIED, scrapedContext: 'Authentic Japanese sushi bar. Award-winning chef. Open for lunch and dinner. Private dining available.' },
    { businessName: 'The Burger Joint', website: 'https://theburgerjoint.com', email: 'hello@theburgerjoint.com', emailStatus: EmailStatus.RISKY, funnelStage: FunnelStage.VERIFIED, scrapedContext: 'Casual burger restaurant with 3 NYC locations. Known for craft burgers and local beers.' },
    { businessName: 'Green Garden Vegan', website: 'https://greengarden.com', email: 'info@greengarden.com', emailStatus: EmailStatus.VALID, funnelStage: FunnelStage.LEAD_APPROVED, scrapedContext: 'Plant-based restaurant serving organic vegan cuisine. Catering services available.' },
    { businessName: 'Spice Route Indian', website: 'https://spiceroute.nyc', email: 'reservations@spiceroute.nyc', emailStatus: EmailStatus.VALID, funnelStage: FunnelStage.CONTACTED, scrapedContext: 'Award-winning Indian restaurant. Authentic recipes from various Indian regions.' },
    { businessName: 'Blue Ocean Seafood', website: 'https://blueocean-nyc.com', email: 'manager@blueocean-nyc.com', emailStatus: EmailStatus.INVALID, funnelStage: FunnelStage.NEW, scrapedContext: 'Fresh seafood restaurant and market. Daily catches from local fishermen.' },
    { businessName: "Chen's Dim Sum Palace", website: 'https://chensdimsum.com', email: 'info@chensdimsum.com', emailStatus: EmailStatus.VALID, funnelStage: FunnelStage.VERIFIED, scrapedContext: 'Traditional Cantonese dim sum. Weekend brunch famous in Chinatown.' },
    { businessName: 'Pizza Roma', website: 'https://pizzaroma.nyc', email: 'orders@pizzaroma.nyc', emailStatus: EmailStatus.VALID, funnelStage: FunnelStage.REPLIED, scrapedContext: 'Authentic Neapolitan pizza. Delivery and dine-in. Family recipes from Naples.' },
  ]

  // Wipe first: create() in a loop duplicates every lead on a re-run
  await prisma.lead.deleteMany({ where: { campaignId: campaign.id } })
  for (const lead of leadsData) {
    await prisma.lead.create({
      data: {
        campaignId: campaign.id,
        ...lead,
        phone: '+1-212-555-' + Math.floor(1000 + Math.random() * 9000),
      },
    })
  }

  console.log('Seed complete.')
  console.log(`Campaign: ${campaign.name} (${campaign.id})`)
  console.log(`Leads created: ${leadsData.length}`)
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect())
