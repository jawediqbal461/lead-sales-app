import TelegramBot from 'node-telegram-bot-api'
import { config } from '../config'
import { logger } from '../lib/logger'
import { prisma } from '../lib/prisma'
import { mailerService } from '../services/mailer'
import { ReviewStatus } from '@prisma/client'

let bot: TelegramBot | null = null

export function getBot(): TelegramBot | null {
  return bot
}

export function initTelegramBot(): void {
  if (!config.telegramBotToken) {
    logger.warn('TELEGRAM_BOT_TOKEN not set — Telegram notifications disabled')
    return
  }

  bot = new TelegramBot(config.telegramBotToken, { polling: true })

  bot.on('callback_query', async (query) => {
    const data = query.data ?? ''
    const chatId = query.message?.chat.id
    if (!chatId) return

    // These buttons send mail and change review state — only the configured chat may press them
    if (!config.telegramChatId || String(chatId) !== String(config.telegramChatId)) {
      logger.warn({ chatId }, 'Telegram callback from an unauthorized chat — ignored')
      await bot!.answerCallbackQuery(query.id, { text: 'Not authorized' })
      return
    }

    try {
      if (data.startsWith('approve_reply_')) {
        const replyId = data.replace('approve_reply_', '')
        await handleApproveReply(replyId, chatId)
        await bot!.answerCallbackQuery(query.id, { text: '✅ Reply sent!' })
      } else if (data.startsWith('dismiss_')) {
        const replyId = data.replace('dismiss_', '')
        await handleDismiss(replyId, chatId)
        await bot!.answerCallbackQuery(query.id, { text: '🗑 Dismissed' })
      } else if (data.startsWith('edit_')) {
        const replyId = data.replace('edit_', '')
        await bot!.sendMessage(chatId, `✏️ Open dashboard to edit:\n${config.dashboardUrl}/replies/${replyId}`)
        await bot!.answerCallbackQuery(query.id)
      }
    } catch (err) {
      logger.error({ err, data }, 'Telegram callback error')
      await bot!.answerCallbackQuery(query.id, { text: '❌ Error processing action' })
    }
  })

  bot.on('error', (err) => logger.error({ err }, 'Telegram bot error'))
  logger.info('Telegram bot initialized')
}

async function handleApproveReply(replyId: string, chatId: number): Promise<void> {
  const reply = await prisma.replyInbox.findUnique({
    where: { id: replyId },
    include: { lead: true },
  })

  if (!reply || !reply.aiDraftReply?.trim()) {
    await bot!.sendMessage(chatId, '❌ Reply not found or no draft available')
    return
  }

  // The button stays tappable after it is used
  if (reply.reviewStatus !== ReviewStatus.PENDING_HUMAN) {
    await bot!.sendMessage(chatId, `Already handled (${reply.reviewStatus})`)
    return
  }

  if (!reply.lead.email) {
    await bot!.sendMessage(chatId, '❌ Lead has no email address')
    return
  }

  const inbox = await mailerService.selectHealthyInbox()
  if (!inbox) {
    await bot!.sendMessage(chatId, '❌ No healthy inbox available')
    return
  }

  await mailerService.sendEmail(inbox, {
    to: reply.lead.email,
    subject: `Re: ${reply.incomingSubject}`,
    body: reply.aiDraftReply,
    inReplyTo: undefined,
  })

  await prisma.replyInbox.update({
    where: { id: replyId },
    data: { reviewStatus: ReviewStatus.APPROVED_SENT },
  })

  await bot!.sendMessage(chatId, `✅ Reply sent to ${reply.lead.email}`)
}

async function handleDismiss(replyId: string, chatId: number): Promise<void> {
  await prisma.replyInbox.update({
    where: { id: replyId },
    data: { reviewStatus: ReviewStatus.DISMISSED },
  })
  await bot!.sendMessage(chatId, '🗑 Reply dismissed')
}

export async function sendReplyAlert(params: {
  replyId: string
  businessName: string
  intent: string
  incomingText: string
  draftReply: string
}): Promise<string | undefined> {
  if (!bot || !config.telegramChatId) return undefined

  const intentEmoji: Record<string, string> = {
    INTERESTED: '🔥',
    OBJECTION: '🤔',
    PRICE_QUERY: '💰',
    NOT_INTERESTED: '❌',
    OOO: '🏖',
    OTHER: '📧',
  }

  const emoji = intentEmoji[params.intent] ?? '📧'
  const truncated = params.incomingText.slice(0, 300)
  const draftTruncated = params.draftReply.slice(0, 300)

  const text = `${emoji} *New Reply — ${params.intent}*\n\n` +
    `*Business:* ${params.businessName}\n\n` +
    `*Their message:*\n${truncated}${params.incomingText.length > 300 ? '...' : ''}\n\n` +
    `*AI Draft Reply:*\n${draftTruncated}${params.draftReply.length > 300 ? '...' : ''}`

  const inlineKeyboard = {
    inline_keyboard: [
      [
        { text: '✅ Approve & Send', callback_data: `approve_reply_${params.replyId}` },
        { text: '✏️ Edit in Dashboard', callback_data: `edit_${params.replyId}` },
      ],
      [
        { text: '🗑 Dismiss', callback_data: `dismiss_${params.replyId}` },
      ],
    ],
  }

  try {
    const msg = await bot.sendMessage(config.telegramChatId, text, {
      parse_mode: 'Markdown',
      reply_markup: inlineKeyboard,
    })
    return String(msg.message_id)
  } catch (err) {
    logger.error({ err }, 'Failed to send Telegram alert')
    return undefined
  }
}

export async function sendCampaignAlert(message: string): Promise<void> {
  if (!bot || !config.telegramChatId) return
  try {
    await bot.sendMessage(config.telegramChatId, message, { parse_mode: 'Markdown' })
  } catch (err) {
    logger.error({ err }, 'Failed to send Telegram campaign alert')
  }
}
