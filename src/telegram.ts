/**
 * Telegram notifications for copy-bot.
 * Uses the Bot API directly via fetch — no library needed.
 */

import { log } from "./config.js";

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";
const CHAT_ID   = process.env.TELEGRAM_CHAT_ID   || "";

function isConfigured(): boolean {
  return !!(BOT_TOKEN && CHAT_ID);
}

export async function tg(text: string): Promise<void> {
  if (!isConfigured()) return;
  try {
    await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: CHAT_ID,
        text,
        parse_mode: "Markdown",
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(8_000),
    });
  } catch (err) {
    log("warn", `Telegram send failed: ${err}`);
  }
}

export function tgEnabled(): boolean {
  return isConfigured();
}
