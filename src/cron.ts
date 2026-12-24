import { getSetting, listMessagesToRetry, setSetting } from './db';
import { getConfig, type Env } from './env';
import { localDate, localHour } from './lib/time';
import { processMessage } from './pipeline';
import { buildDailyReport } from './report';
import { retrySync } from './sync/index';
import { escapeHtml, sendTelegram, telegramOn } from './telegram';

const MAX_PARSE_ATTEMPTS = 3;
const MAX_PARSE_PER_RUN = 5;
const MAX_SYNC_PER_RUN = 15;
const MAX_ALERT_ERROR_LENGTH = 200;

export async function handleScheduled(env: Env, scheduledTimeMs: number): Promise<void> {
  await step('parse retry', async () => {
    const messages = await listMessagesToRetry(env.DB, MAX_PARSE_ATTEMPTS, MAX_PARSE_PER_RUN);
    for (const message of messages) await processMessage(env, message.id);
  });

  await step('sync retry', () => retrySync(env, MAX_SYNC_PER_RUN));

  await step('alerts', async () => {
    if (!telegramOn(env)) return;
    const today = localDate(new Date(scheduledTimeMs).toISOString(), getConfig(env).timezone);
    await alert(
      env,
      'last_alert_date_parse',
      today,
      'message(s) could not be parsed',
      `SELECT COUNT(*) AS count,
         (SELECT error FROM messages WHERE status = 'failed' ORDER BY received_at DESC LIMIT 1) AS error
       FROM messages WHERE status = 'failed'`,
    );
    await alert(
      env,
      'last_alert_date_sync',
      today,
      'sync(s) failed',
      `SELECT COUNT(*) AS count,
         (SELECT last_error FROM sync_state WHERE status = 'failed' ORDER BY updated_at DESC LIMIT 1) AS error
       FROM sync_state WHERE status = 'failed'`,
    );
  });

  await step('daily report', async () => {
    if (!telegramOn(env)) return;
    const { timezone, reportHour } = getConfig(env);
    const now = new Date(scheduledTimeMs).toISOString();
    if (localHour(now, timezone) < reportHour) return;
    const today = localDate(now, timezone);
    if ((await getSetting(env.DB, 'last_report_date')) === today) return;
    if (await sendTelegram(env, await buildDailyReport(env, today))) {
      await setSetting(env.DB, 'last_report_date', today);
    }
  });
}

async function step(name: string, run: () => Promise<unknown>): Promise<void> {
  try {
    await run();
  } catch (error) {
    console.error(`cron ${name} failed: ${error instanceof Error ? error.message : 'unknown error'}`);
  }
}

async function alert(env: Env, key: string, today: string, what: string, sql: string): Promise<void> {
  if ((await getSetting(env.DB, key)) === today) return;
  const row = await env.DB.prepare(sql).first<{ count: number; error: string | null }>();
  if (!row || row.count === 0) return;
  const error = escapeHtml((row.error ?? 'unknown').slice(0, MAX_ALERT_ERROR_LENGTH));
  if (await sendTelegram(env, `${row.count} ${what}. Last error: ${error}`)) {
    await setSetting(env.DB, key, today);
  }
}
