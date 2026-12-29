import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai'
import axios from 'axios'
import { config } from '../config'
import { logger } from '../lib/logger'
import { AiIntent } from '@prisma/client'

async function groqJson<T>(systemPrompt: string, userPrompt: string): Promise<T | null> {
  if (!config.groqApiKey) return null
  try {
    const res = await axios.post(
      'https://api.groq.com/openai/v1/chat/completions',
      {
        model: 'llama-3.3-70b-versatile',
        messages: [
          { role: 'system', content: systemPrompt + '\nRespond ONLY with valid JSON, no markdown.' },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.3,
        max_tokens: 1500,
      },
      { headers: { Authorization: `Bearer ${config.groqApiKey}`, 'Content-Type': 'application/json' }, timeout: 30000 }
    )
    const text: string = res.data.choices[0].message.content as string
    return JSON.parse(text.replace(/```json\n?|\n?```/g, '').trim()) as T
  } catch (err) {
    logger.error({ err }, 'Groq API call failed')
    return null
  }
}

export interface CampaignBlueprint {
  campaign_name: string
  icp: string
  search_queries: string[]
  offer_summary: string
  angle: string
  cta_type: string
}

const MOCK_BLUEPRINT: CampaignBlueprint = {
  campaign_name: 'New AI Campaign',
  icp: 'Small business owners looking to grow',
  search_queries: ['small businesses near me', 'local business owners', 'startup founders', 'entrepreneurs', 'business growth services'],
  offer_summary: 'We help businesses grow through automated outreach and lead generation.',
  angle: 'Save time and generate more leads with AI-powered outreach',
  cta_type: 'BOOK_CALL',
}

export interface EmailStep {
  subject: string
  body: string
}

export interface EmailSequenceResult {
  step1: EmailStep
  step2: EmailStep
  step3: EmailStep
}

export interface ReplyClassification {
  intent: AiIntent
  draftReply: string
}

const MOCK_SEQUENCE: EmailSequenceResult = {
  step1: {
    subject: 'Quick question about {{businessName}}',
    body: `Hi {{firstName}},

I came across {{businessName}} and was impressed by what you're doing.

We help businesses like yours get more clients through targeted outreach — and we're currently offering a free 30-day trial.

Would it be worth a quick 15-minute call this week to explore if we're a fit?

Best,
{{senderName}}`,
  },
  step2: {
    subject: 'Re: Quick question about {{businessName}}',
    body: `Hi {{firstName}},

Just following up on my email from a few days ago — wanted to make sure it didn't get lost.

We've helped similar businesses in your area increase their client base by 30%+ in the first month.

Happy to share a few case studies if that would be helpful. Worth a quick chat?

Best,
{{senderName}}`,
  },
  step3: {
    subject: 'Last note — {{businessName}}',
    body: `Hi {{firstName}},

I'll keep this brief — I don't want to keep cluttering your inbox.

If growing your client base isn't a priority right now, totally understand. But if you'd ever like to revisit, feel free to book a call: {{bookingLink}}

Wishing you continued success with {{businessName}}.

Best,
{{senderName}}`,
  },
}

export class GeminiService {
  private client: GoogleGenerativeAI | null = null

  private getClient(): GoogleGenerativeAI {
    if (!this.client) {
      if (!config.geminiApiKey) throw new Error('GEMINI_API_KEY not configured')
      this.client = new GoogleGenerativeAI(config.geminiApiKey)
    }
    return this.client
  }

  async generateSequence(leadContext: string, offerPrompt: string): Promise<EmailSequenceResult> {
    if (!config.geminiApiKey) {
      logger.warn('GEMINI_API_KEY not set — returning mock sequence')
      return MOCK_SEQUENCE
    }

    try {
      const model = this.getClient().getGenerativeModel({
        model: 'gemini-2.5-flash',
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: SchemaType.OBJECT,
            properties: {
              step1: {
                type: SchemaType.OBJECT,
                properties: {
                  subject: { type: SchemaType.STRING },
                  body: { type: SchemaType.STRING },
                },
                required: ['subject', 'body'],
              },
              step2: {
                type: SchemaType.OBJECT,
                properties: {
                  subject: { type: SchemaType.STRING },
                  body: { type: SchemaType.STRING },
                },
                required: ['subject', 'body'],
              },
              step3: {
                type: SchemaType.OBJECT,
                properties: {
                  subject: { type: SchemaType.STRING },
                  body: { type: SchemaType.STRING },
                },
                required: ['subject', 'body'],
              },
            },
            required: ['step1', 'step2', 'step3'],
          },
        },
      })

      const prompt = `You are an expert cold email copywriter. Write a 3-step cold email sequence for outreach.

BUSINESS CONTEXT:
${leadContext}

OUR OFFER:
${offerPrompt}

Write 3 emails:
- Step 1 (Day 1): Introduction, hook, soft CTA
- Step 2 (Day 3-4): Follow-up, add social proof, ask for call
- Step 3 (Day 7-8): Final break-up email, low-pressure, leave door open

Use {{firstName}}, {{businessName}}, {{senderName}}, {{bookingLink}} as placeholders.
Keep each email under 150 words. Be conversational, not salesy.`

      const result = await model.generateContent(prompt)
      const text = result.response.text()
      return JSON.parse(text) as EmailSequenceResult
    } catch (err) {
      logger.error({ err }, 'Gemini generateSequence failed — using mock')
      return MOCK_SEQUENCE
    }
  }

  async generateCampaignBlueprint(siteText: string, url: string, campaignType?: string): Promise<CampaignBlueprint> {
    const typeInstructions: Record<string, string> = {
      direct_outreach: `TARGET TYPE: Direct B2B Outreach
- search_queries: 5-7 Google Maps / Google Search queries to find LOCAL BUSINESS OWNERS and decision makers (e.g. "plumbers in New York", "restaurant owners Chicago", "dental clinic owners Los Angeles")
- icp: Describe the business owner or decision maker persona
- cta_type: Use BOOK_CALL or AUDIT`,
      influencer: `TARGET TYPE: YouTubers & Influencers / Content Creators
- search_queries: 5-7 search queries to find CONTENT CREATORS in relevant niches (e.g. "tech YouTubers", "Instagram lifestyle influencers", "marketing podcast hosts", "finance TikTokers")
- icp: Describe the content creator profile (niche, audience size, platform)
- cta_type: Use COLLAB or DEMO`,
      affiliate: `TARGET TYPE: Affiliates & Digital Marketers
- search_queries: 5-7 queries to find AFFILIATE MARKETERS, media buyers, marketing agencies (e.g. "affiliate marketing blogs", "performance marketing agencies", "CPA network affiliates", "media buying agencies")
- icp: Describe the affiliate/marketer profile
- cta_type: Use AFFILIATE_JOIN or BOOK_CALL`,
      ecommerce: `TARGET TYPE: E-commerce Store Owners
- search_queries: 5-7 queries to find ONLINE STORE OWNERS (e.g. "Shopify store owners", "WooCommerce clothing stores", "dropshipping entrepreneurs", "Amazon FBA sellers")
- icp: Describe the e-commerce store owner profile
- cta_type: Use FREE_TRIAL or DEMO`,
    }

    const typeGuide = campaignType && typeInstructions[campaignType]
      ? typeInstructions[campaignType]
      : `TARGET TYPE: General Outreach
- search_queries: 5-7 specific Google search queries to find potential customers`

    const blueprintPrompt = `Analyze this website and generate a targeted cold outreach campaign blueprint.

WEBSITE URL: ${url}

SITE CONTENT:
${siteText.slice(0, 3000)}

${typeGuide}

Return JSON with EXACTLY these keys (no extra text, pure JSON):
{
  "campaign_name": "short descriptive name",
  "icp": "1-2 sentence description of ideal target",
  "search_queries": ["query1", "query2", "query3", "query4", "query5"],
  "offer_summary": "what this company offers, written as a cold email value prop",
  "angle": "the main pain point or hook for outreach",
  "cta_type": "one of: BOOK_CALL, FREE_TRIAL, DEMO, AUDIT, AFFILIATE_JOIN, COLLAB"
}`

    if (!config.geminiApiKey && config.groqApiKey) {
      logger.info('Using Groq for blueprint generation')
      const result = await groqJson<CampaignBlueprint>('You are an expert outreach strategist.', blueprintPrompt)
      if (result) return result
    }
    if (!config.geminiApiKey) {
      logger.warn('No AI key configured — returning mock blueprint')
      return { ...MOCK_BLUEPRINT, campaign_name: `Campaign from ${url}` }
    }
    try {
      const model = this.getClient().getGenerativeModel({
        model: 'gemini-2.5-flash',
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: SchemaType.OBJECT,
            properties: {
              campaign_name: { type: SchemaType.STRING },
              icp: { type: SchemaType.STRING },
              search_queries: { type: SchemaType.ARRAY, items: { type: SchemaType.STRING } },
              offer_summary: { type: SchemaType.STRING },
              angle: { type: SchemaType.STRING },
              cta_type: { type: SchemaType.STRING, enum: ['BOOK_CALL', 'FREE_TRIAL', 'DEMO', 'AUDIT'] },
            },
            required: ['campaign_name', 'icp', 'search_queries', 'offer_summary', 'angle', 'cta_type'],
          },
        },
      })
      const prompt = `Analyze this website content and generate a cold outreach campaign blueprint.

WEBSITE URL: ${url}

SITE CONTENT:
${siteText}

Generate:
- campaign_name: Short campaign name
- icp: Ideal Customer Profile (who they sell to, 1-2 sentences)
- search_queries: 5 Google Maps search queries to find potential customers
- offer_summary: What this company offers for a cold email
- angle: The outreach angle (pain point to lead with)
- cta_type: One of BOOK_CALL, FREE_TRIAL, DEMO, AUDIT`

      const result = await model.generateContent(prompt)
      return JSON.parse(result.response.text()) as CampaignBlueprint
    } catch (err) {
      logger.error({ err }, 'Gemini generateCampaignBlueprint failed — using mock')
      return { ...MOCK_BLUEPRINT, campaign_name: `Campaign from ${url}` }
    }
  }

  async classifyAndDraftReply(incomingText: string, offerContext: string): Promise<ReplyClassification> {
    if (!config.geminiApiKey) {
      logger.warn('GEMINI_API_KEY not set — returning mock classification')
      return { intent: AiIntent.OTHER, draftReply: 'Thank you for your reply. I will get back to you shortly.' }
    }

    try {
      const model = this.getClient().getGenerativeModel({
        model: 'gemini-2.5-flash',
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: SchemaType.OBJECT,
            properties: {
              intent: {
                type: SchemaType.STRING,
                enum: ['INTERESTED', 'OBJECTION', 'PRICE_QUERY', 'NOT_INTERESTED', 'OOO', 'OTHER'],
              },
              draftReply: { type: SchemaType.STRING },
            },
            required: ['intent', 'draftReply'],
          },
        },
      })

      const prompt = `Classify this email reply and draft a response.

REPLY RECEIVED:
${incomingText}

OUR OFFER CONTEXT:
${offerContext}

INTENT OPTIONS:
- INTERESTED: They want to know more, want to book a call, or are ready to proceed
- OBJECTION: They have a concern (timing, trust, etc.) that can be addressed
- PRICE_QUERY: They asked about pricing, cost, or packages
- NOT_INTERESTED: Clearly not interested, wants to be removed, or unsubscribe
- OOO: Out-of-office auto-reply
- OTHER: Anything else

Draft a helpful, natural reply under 100 words. For NOT_INTERESTED, write an unsubscribe confirmation.`

      const result = await model.generateContent(prompt)
      const text = result.response.text()
      const parsed = JSON.parse(text) as ReplyClassification
      return parsed
    } catch (err) {
      logger.error({ err }, 'Gemini classifyAndDraftReply failed')
      return { intent: AiIntent.OTHER, draftReply: 'Thank you for your reply. I will follow up with you shortly.' }
    }
  }
}

export const geminiService = new GeminiService()
