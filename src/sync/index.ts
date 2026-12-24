import { getSetting, getTransaction, insertMissingSyncRows, listSyncToRetry, markSync, upsertSyncState } from '../db';
import { getConfig, type Env } from '../env';
import { imageUrl } from '../images';
import { nowIso, toLocalIso } from '../lib/time';
import type { Channel, PushResult, SyncPayload, SyncStateRow, TransactionRow } from '../types';
import { pushToNotion } from './notion';
import { pushToSheets } from './sheets';

const MAX_SYNC_ATTEMPTS = 5;
const MAX_ERROR_LENGTH = 300;

export function activeChannels(env: Env): Channel[] {
  const channels: Channel[] = [];
  if (env.SHEETS_WEBHOOK_URL && env.SHEETS_SECRET) channels.push('sheets');
  if (env.NOTION_TOKEN && env.NOTION_PAGE_ID) channels.push('notion');
  return channels;
}

export async function buildPayload(env: Env, tx: TransactionRow): Promise<SyncPayload> {
  const appUrl = tx.image_key ? await getSetting(env.DB, 'app_url') : null;
  return {
    id: tx.id,
    time: toLocalIso(tx.occurred_at, getConfig(env).timezone),
    bank: tx.bank,
    direction: tx.direction,
    amount: tx.amount,
    balance: tx.balance,
    counterparty: tx.counterparty,
    memo: tx.memo,
    category: tx.category,
    image: tx.image_key && appUrl ? await imageUrl(env, appUrl, tx.image_key.slice('img/'.length)) : null,
  };
}

export async function syncTransaction(env: Env, transactionId: string): Promise<void> {
  try {
    const channels = activeChannels(env);
    if (channels.length === 0 || !(await getTransaction(env.DB, transactionId))) return;
    await Promise.all(
      channels.map(async (channel) => {
        try {
          await upsertSyncState(env.DB, transactionId, channel);
          const row = await env.DB.prepare('SELECT * FROM sync_state WHERE transaction_id = ? AND channel = ?')
            .bind(transactionId, channel)
            .first<SyncStateRow>();
          if (row?.status === 'pending') await pushRow(env, row);
        } catch (error) {
          logError(channel, error);
        }
      }),
    );
  } catch (error) {
    logError('sync', error);
  }
}

export async function retrySync(env: Env, limit: number): Promise<{ done: number; failed: number }> {
  const count = { done: 0, failed: 0 };
  try {
    const channels = activeChannels(env);
    for (const channel of channels) await insertMissingSyncRows(env.DB, channel, nowIso());
    // One at a time: Notion allows about 3 requests a second, and parallel first pushes would each create a database.
    for (const row of await listSyncToRetry(env.DB, channels, MAX_SYNC_ATTEMPTS, limit)) {
      try {
        if (await pushRow(env, row)) count.done++;
        else count.failed++;
      } catch (error) {
        count.failed++;
        logError(row.channel, error);
      }
    }
  } catch (error) {
    logError('retry', error);
  }
  return count;
}

async function pushRow(env: Env, row: SyncStateRow): Promise<boolean> {
  let result: PushResult;
  try {
    const tx = await getTransaction(env.DB, row.transaction_id);
    if (!tx) {
      result = { ok: false, error: 'transaction not found' };
    } else {
      const payload = await buildPayload(env, tx);
      result =
        row.channel === 'sheets' ? await pushToSheets(env, payload) : await pushToNotion(env, payload, row.attempts);
    }
  } catch {
    // The thrown message is dropped because it can hold a URL or a secret.
    result = { ok: false, error: 'sync failed before a reply' };
  }
  const attempts = row.attempts + 1;
  await markSync(env.DB, row.transaction_id, row.channel, {
    status: result.ok ? 'done' : attempts >= MAX_SYNC_ATTEMPTS ? 'failed' : 'pending',
    remoteId: result.ok ? result.remoteId : undefined,
    error: result.ok ? undefined : result.error.slice(0, MAX_ERROR_LENGTH),
    attempts,
  });
  return result.ok;
}

function logError(scope: string, error: unknown): void {
  console.error(`${scope} sync error: ${error instanceof Error ? error.name : 'unknown'}`);
}
