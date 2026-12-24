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
// The ingest request can still be parsing a message this young.
const INGEST_GRACE_MS = 2 * 60_000;
const ALERT_WINDOW_MS = 24 * 60 * 60_000;

export async function handleScheduled(env: Env, scheduledTimeMs: number): Promise<void> {
  await step('parse retry', async () => {
    // Ask for more than one run takes, so that skipped rows do not use up the cap.
    const messages = await listMessagesToRetry(env.DB, MAX_PARSE_ATTEMPTS, MAX_PARSE_PER_RUN * 10);
    const eligible = messages.filter(
      (m) => !(m.status === 'pending' && scheduledTimeMs - Date.parse(m.received_at) < INGEST_GRACE_MS),
    );
    for (const message of eligible.slice(0, MAX_PARSE_PER_RUN)) await processMessage(env, message.id);
  });

  await step('sync retry', () => retrySync(env, MAX_SYNC_PER_RUN));

  await step('alerts', async () => {
    if (!telegramOn(env)) return;
    const today = localDate(new Date(scheduledTimeMs).toISOString(), getConfig(env).timezone);
    // Older failures were reported before and would repeat the alert every day.
    const since = new Date(scheduledTimeMs - ALERT_WINDOW_MS).toISOString();
    await alert(
      env,
      'last_alert_date_parse',
      today,
      since,
      'message(s) could not be parsed',
      `SELECT COUNT(*) AS count,
         (SELECT error FROM messages WHERE status = 'failed' AND received_at >= ?1
          ORDER BY received_at DESC LIMIT 1) AS error
       FROM messages WHERE status = 'failed' AND received_at >= ?1`,
    );
    await alert(
      env,
      'last_alert_date_sync',
      today,
      since,
      'sync(s) failed',
      `SELECT COUNT(*) AS count,
         (SELECT last_error FROM sync_state WHERE status = 'failed' AND updated_at >= ?1
          ORDER BY updated_at DESC LIMIT 1) AS error
       FROM sync_state WHERE status = 'failed' AND updated_at >= ?1`,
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

async function alert(
  env: Env,
  key: string,
  today: string,
  since: string,
  what: string,
  sql: string,
): Promise<void> {
  if ((await getSetting(env.DB, key)) === today) return;
  const row = await env.DB.prepare(sql)
    .bind(since)
    .first<{ count: number; error: string | null }>();
  if (!row || row.count === 0) return;
  const error = escapeHtml((row.error ?? 'unknown').slice(0, MAX_ALERT_ERROR_LENGTH));
  if (await sendTelegram(env, `${row.count} ${what}. Last error: ${error}`)) {
    await setSetting(env.DB, key, today);
  }
}
