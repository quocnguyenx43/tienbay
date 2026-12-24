import type { Env } from './env';

const MAX_TEXT_LENGTH = 4096;
const TIMEOUT_MS = 10_000;

export function telegramOn(env: Env): boolean {
  return Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID);
}

export async function sendTelegram(env: Env, html: string): Promise<boolean> {
  if (!telegramOn(env)) return false;
  try {
    const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: cut(html), parse_mode: 'HTML' }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const result = await response.json<{ ok?: boolean }>();
    if (result.ok === true) return true;
    console.error(`telegram send failed with status ${response.status}`);
  } catch {
    // The error is not logged: a fetch error message can hold the URL, which holds the bot token.
    console.error('telegram send failed');
  }
  return false;
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Telegram rejects the whole message when a tag or an entity is broken, so cut at a line end.
function cut(html: string): string {
  if (html.length <= MAX_TEXT_LENGTH) return html;
  const head = html.slice(0, MAX_TEXT_LENGTH);
  const lineEnd = head.lastIndexOf('\n');
  return lineEnd > 0 ? head.slice(0, lineEnd) : head.replace(/&[a-z]*$/, '');
}
