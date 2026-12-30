/** Everything that differs between campaign types: who to look for, and what to tell them. */
export interface CampaignType {
  key: string
  label: string
  /** Lead types that belong in this campaign; anything else is off-target */
  leadTypes: string[]
  buyer: string
  queryRule: string
  writing: string
  defaultOffer: string
}

/** Never a lead in any campaign */
export const OFF_TARGET = ['competitor', 'media', 'directory', 'other']

export const CAMPAIGN_TYPES: Record<string, CampaignType> = {
  direct_outreach: {
    key: 'direct_outreach',
    label: 'Direct clients',
    leadTypes: ['seo_agency', 'marketing_agency', 'freelancer', 'ecommerce', 'saas', 'blogger', 'local_business'],
    buyer: 'a business or professional who would pay for this product and use it themselves',
    queryRule: 'Each search query must find the website of a buyer, written as WHO they are (e.g. "seo agency manchester", "freelance seo consultant"). Never topics, questions, how-to phrases, "best" or "top 10": those return articles, not buyers.',
    writing: 'A short sales email from one business to another: their likely problem, what the product does about it, one soft question.',
    defaultOffer: '',
  },
  influencer: {
    key: 'influencer',
    label: 'Influencers',
    leadTypes: ['youtuber', 'instagram_creator', 'tiktok_creator', 'blogger', 'podcaster', 'newsletter_writer'],
    buyer: 'a content creator with their own audience (YouTube, Instagram, TikTok, blog, podcast or newsletter) who could make content about this product. Companies, agencies and software tools are NOT creators and score below 30',
    queryRule: 'Each search query is a short topic that relevant creators publish about (e.g. "seo tutorial", "ahrefs review", "blogging tips"). It is used to search YouTube, Instagram and TikTok.',
    writing: 'A collaboration invitation to a creator, not a sales pitch: say you like their topic, ask them to make a video or post, and state exactly what they get.',
    defaultOffer: 'We would love you to make a video about our product. In return: a paid plan free for a limited time, 20% affiliate commission on sales for one year, and a paid fee for the video (amount to be agreed).',
  },
  affiliate: {
    key: 'affiliate',
    label: 'Affiliates',
    leadTypes: ['affiliate_marketer', 'review_site', 'youtuber', 'blogger', 'newsletter_writer', 'media_buyer', 'marketing_agency'],
    buyer: 'someone who earns by recommending products to an audience: affiliate marketers, review and comparison sites, niche bloggers, YouTubers, newsletter writers, media buyers',
    queryRule: 'Each search query must find people who review or recommend tools like this one (e.g. "seo tools review blog", "affiliate marketer software reviews").',
    writing: 'An invitation to the affiliate programme: who the product suits, the commission and the free access, one question.',
    defaultOffer: 'Join our affiliate programme: 20% commission on every sale for one year, plus a paid plan free so you can try it before recommending it.',
  },
  ecommerce: {
    key: 'ecommerce',
    label: 'E-commerce stores',
    leadTypes: ['shopify_store', 'woocommerce_store', 'marketplace_seller', 'dtc_brand', 'ecommerce'],
    buyer: 'an online store or product brand that sells to shoppers and would use this product',
    queryRule: 'Each search query must find online stores, written as what they sell (e.g. "organic skincare shop online", "handmade leather bags store").',
    writing: 'A short sales email to a store owner tied to what they sell, with one soft question.',
    defaultOffer: '',
  },
}

export function campaignType(key: string | null | undefined): CampaignType {
  return CAMPAIGN_TYPES[key ?? ''] ?? CAMPAIGN_TYPES.direct_outreach
}

/** Campaigns made before the column existed carry the type in their name. */
export function typeOf(campaign: { campaignType?: string | null; name: string }): CampaignType {
  return campaignType(campaign.campaignType ?? /(influencer|affiliate|ecommerce|direct_outreach)\s*$/.exec(campaign.name)?.[1])
}
