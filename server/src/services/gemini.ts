import { GoogleGenerativeAI, SchemaType } from '@google/generative-ai'
import { config } from '../config'
import { logger } from '../lib/logger'
import { AiIntent } from '@prisma/client'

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
