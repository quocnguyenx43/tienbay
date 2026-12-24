import { getConfig, type Env } from './env';
import { dayBoundsUtc, localDate, nowIso, toLocalIso } from './lib/time';
import { escapeHtml } from './telegram';
import type { Direction, Health, MessageStatus, SyncStatus } from './types';

const MEMO_LABEL_LENGTH = 20;

interface Totals {
  failed_total: number;
  needs_review: number;
  last_message_at: string | null;
  last_error: string | null;
}

interface CategorySum {
  direction: Direction;
  category: string;
  total: number;
  count: number;
}

interface Largest {
  amount: number;
  counterparty: string | null;
  memo: string | null;
  bank: string;
}

export async function buildHealth(env: Env, date?: string): Promise<Health> {
  const { timezone } = getConfig(env);
  const day = date ?? localDate(nowIso(), timezone);
  const { start, end } = dayBoundsUtc(day, timezone);

  const [messages, totals, sync] = await env.DB.batch([
    env.DB.prepare(
      'SELECT status, COUNT(*) AS count FROM messages WHERE received_at >= ? AND received_at < ? GROUP BY status',
    ).bind(start, end),
    env.DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM messages WHERE status = 'failed') AS failed_total,
         (SELECT COUNT(*) FROM transactions
          WHERE needs_review = 1 AND created_at >= ? AND created_at < ?) AS needs_review,
         (SELECT MAX(received_at) FROM messages) AS last_message_at,
         COALESCE(
           (SELECT error FROM messages WHERE status = 'failed' AND error IS NOT NULL
            ORDER BY received_at DESC LIMIT 1),
           (SELECT last_error FROM sync_state WHERE status IN ('pending', 'failed') AND last_error IS NOT NULL
            ORDER BY updated_at DESC LIMIT 1)
         ) AS last_error`,
    ).bind(start, end),
    env.DB.prepare(
      `SELECT status, COUNT(*) AS count FROM sync_state WHERE status IN ('pending', 'failed') GROUP BY status`,
    ),
  ]);

  const byStatus: Record<MessageStatus, number> = { pending: 0, parsed: 0, ignored: 0, duplicate: 0, failed: 0 };
  for (const row of messages.results as { status: MessageStatus; count: number }[]) byStatus[row.status] = row.count;

  const syncByStatus: Partial<Record<SyncStatus, number>> = {};
  for (const row of sync.results as { status: SyncStatus; count: number }[]) syncByStatus[row.status] = row.count;

  return {
    date: day,
    received: Object.values(byStatus).reduce((sum, count) => sum + count, 0),
    ...byStatus,
    ...(totals.results[0] as unknown as Totals),
    sync_backlog: syncByStatus.pending ?? 0,
    sync_failed: syncByStatus.failed ?? 0,
  };
}

export async function buildDailyReport(env: Env, date: string): Promise<string> {
  const { timezone } = getConfig(env);
  const { start, end } = dayBoundsUtc(date, timezone);
  const health = await buildHealth(env, date);

  const [sums, largest] = await env.DB.batch([
    env.DB.prepare(
      `SELECT direction, category, SUM(amount) AS total, COUNT(*) AS count FROM transactions
       WHERE occurred_at >= ? AND occurred_at < ? GROUP BY direction, category ORDER BY total DESC, category`,
    ).bind(start, end),
    env.DB.prepare(
      `SELECT amount, counterparty, memo, bank FROM transactions
       WHERE direction = 'out' AND occurred_at >= ? AND occurred_at < ? ORDER BY amount DESC, occurred_at LIMIT 3`,
    ).bind(start, end),
  ]);
  const categories = sums.results as unknown as CategorySum[];

  const lines = [`<b>tienbay ${date.slice(8, 10)}/${date.slice(5, 7)}</b>`];
  if (categories.length === 0) {
    lines.push('No transactions.');
  } else {
    lines.push(`Out ${flow(categories, 'out')}   In ${flow(categories, 'in')}`);
    const top = categories.filter((row) => row.direction === 'out').slice(0, 3);
    if (top.length > 0) {
      lines.push(`Top: ${top.map((row) => `${escapeHtml(row.category)} ${money(row.total)}`).join(', ')}`);
      const items = (largest.results as unknown as Largest[]).map(
        (row) => `${money(row.amount)} ${escapeHtml(label(row))}`,
      );
      lines.push(`Largest: ${items.join(', ')}`);
    }
  }
  if (health.needs_review > 0) lines.push(`Needs review: ${health.needs_review}`);

  const last = health.last_message_at ? lastMessageTime(health.last_message_at, date, timezone) : 'none';
  lines.push(
    `Health: ${health.received} received, ${health.parsed} parsed, ${health.ignored} ignored, ` +
      `${health.failed} failed. Sync backlog ${health.sync_backlog}. Last message ${last}.`,
  );
  return lines.join('\n');
}

function lastMessageTime(utc: string, reportDate: string, timezone: string): string {
  const local = toLocalIso(utc, timezone);
  const time = local.slice(11, 16);
  return local.startsWith(reportDate) ? time : `${local.slice(8, 10)}/${local.slice(5, 7)} ${time}`;
}

function money(amount: number): string {
  return String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function flow(categories: CategorySum[], direction: Direction): string {
  const rows = categories.filter((row) => row.direction === direction);
  const total = rows.reduce((sum, row) => sum + row.total, 0);
  const count = rows.reduce((sum, row) => sum + row.count, 0);
  return `${money(total)} (${count})`;
}

function label({ counterparty, memo, bank }: Largest): string {
  // By code point, so the cut does not split a surrogate pair.
  const text = counterparty || (memo ? Array.from(memo).slice(0, MEMO_LABEL_LENGTH).join('') : bank);
  return text.replace(/\s+/g, ' ');
}
