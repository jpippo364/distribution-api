/**
 * Telegram message sender for distribution-api alerts.
 * Uses bot token and chat ID from environment variables.
 */

/**
 * Send a Telegram message via the Bot API.
 * Returns true on success, false on failure.
 * Never throws — webhook endpoints must still return 200 even if Telegram is unreachable.
 */
export async function sendTelegramMessage(text: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN
  const chatId = process.env.TELEGRAM_CHAT_ID

  if (!token || !chatId) {
    console.warn('[telegram] TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not set — skipping notification')
    return false
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
      }),
    })

    if (!res.ok) {
      const body = await res.text()
      console.error(`[telegram] API error ${res.status}: ${body}`)
      return false
    }

    return true
  } catch (err) {
    console.error('[telegram] Failed to send message:', err)
    return false
  }
}
