import { nowIso } from './lib/time';
import type {
  Channel,
  Direction,
  MessageKind,
  MessageRow,
  SyncStateRow,
  SyncStatus,
  TransactionRow,
} from './types';

const MESSAGE_COLUMNS = [
  'id',
  'received_at',
  'kind',
  'app',
  'title',
  'body',
  'image_key',
  'content_hash',
  'status',
  'attempts',
  'error',
  'model',
  'transaction_id',
] as const satisfies readonly (keyof MessageRow)[];

const TRANSACTION_COLUMNS = [
  'id',
  'message_id',
  'occurred_at',
  'bank',
  'account_tail',
  'direction',
  'amount',
  'balance',
  'counterparty',
  'memo',
  'category',
  'confidence',
  'needs_review',
  'source_kind',
  'image_key',
  'created_at',
] as const satisfies readonly (keyof TransactionRow)[];

function placeholders(count: number): string {
  return Array(count).fill('?').join(', ');
}

export async function insertMessage(db: D1Database, row: MessageRow): Promise<void> {
  await db
    .prepare(`INSERT INTO messages (${MESSAGE_COLUMNS.join(', ')}) VALUES (${placeholders(MESSAGE_COLUMNS.length)})`)
    .bind(...MESSAGE_COLUMNS.map((column) => row[column]))
    .run();
}

export async function getMessage(db: D1Database, id: string): Promise<MessageRow | null> {
  return db.prepare('SELECT * FROM messages WHERE id = ?').bind(id).first<MessageRow>();
}

export async function findRecentMessageByHash(
  db: D1Database,
  hash: string,
  sinceIso: string,
): Promise<MessageRow | null> {
  return db
    .prepare(
      `SELECT * FROM messages WHERE content_hash = ? AND received_at >= ? AND status != 'duplicate'
       ORDER BY received_at DESC LIMIT 1`,
    )
    .bind(hash, sinceIso)
    .first<MessageRow>();
}

export async function updateMessage(db: D1Database, id: string, patch: Partial<MessageRow>): Promise<void> {
  const entries = Object.entries(patch).filter(([, value]) => value !== undefined);
  if (entries.length === 0) return;
  for (const [column] of entries) {
    if (!(MESSAGE_COLUMNS as readonly string[]).includes(column)) throw new Error(`unknown column: ${column}`);
  }
  const assignments = entries.map(([column]) => `${column} = ?`).join(', ');
  await db
    .prepare(`UPDATE messages SET ${assignments} WHERE id = ?`)
    .bind(...entries.map(([, value]) => value), id)
    .run();
}

export async function listMessagesToRetry(db: D1Database, maxAttempts: number, limit: number): Promise<MessageRow[]> {
  const { results } = await db
    .prepare(
      `SELECT * FROM messages WHERE status IN ('pending', 'failed') AND attempts < ?
       ORDER BY received_at, id LIMIT ?`,
    )
    .bind(maxAttempts, limit)
    .all<MessageRow>();
  return results;
}

export async function insertTransaction(db: D1Database, row: TransactionRow): Promise<void> {
  await db
    .prepare(
      `INSERT INTO transactions (${TRANSACTION_COLUMNS.join(', ')})
       VALUES (${placeholders(TRANSACTION_COLUMNS.length)})`,
    )
    .bind(...TRANSACTION_COLUMNS.map((column) => row[column]))
    .run();
}

export async function getTransaction(db: D1Database, id: string): Promise<TransactionRow | null> {
  return db.prepare('SELECT * FROM transactions WHERE id = ?').bind(id).first<TransactionRow>();
}

export async function findMergeCandidate(
  db: D1Database,
  direction: Direction,
  amount: number,
  fromIso: string,
  toIso: string,
  otherSourceKind: MessageKind,
): Promise<TransactionRow | null> {
  return db
    .prepare(
      `SELECT * FROM transactions
       WHERE direction = ? AND amount = ? AND occurred_at BETWEEN ? AND ? AND source_kind = ?
       ORDER BY image_key IS NOT NULL, occurred_at DESC LIMIT 1`,
    )
    .bind(direction, amount, fromIso, toIso, otherSourceKind)
    .first<TransactionRow>();
}

export async function setTransactionImage(db: D1Database, id: string, imageKey: string): Promise<void> {
  await db.prepare('UPDATE transactions SET image_key = ? WHERE id = ?').bind(imageKey, id).run();
}

// `from` is inclusive and `to` is exclusive, the same as dayBoundsUtc.
export async function listTransactions(
  db: D1Database,
  f: {
    from?: string;
    to?: string;
    category?: string;
    direction?: Direction;
    bank?: string;
    query?: string;
    limit?: number;
  },
): Promise<TransactionRow[]> {
  const where: string[] = [];
  const values: (string | number)[] = [];
  const add = (condition: string, ...bound: string[]) => {
    where.push(condition);
    values.push(...bound);
  };
  if (f.from) add('occurred_at >= ?', f.from);
  if (f.to) add('occurred_at < ?', f.to);
  if (f.category) add('category = ?', f.category);
  if (f.direction) add('direction = ?', f.direction);
  if (f.bank) add('bank = ?', f.bank);
  // D1 limits a LIKE pattern to 50 bytes, so match substrings with instr.
  if (f.query) {
    add("(instr(lower(ifnull(memo, '')), lower(?)) > 0 OR instr(lower(ifnull(counterparty, '')), lower(?)) > 0)", f.query, f.query);
  }
  const limit = Math.min(Math.max(Math.trunc(f.limit ?? 50), 1), 200);
  const { results } = await db
    .prepare(
      `SELECT * FROM transactions ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY occurred_at DESC, id DESC LIMIT ?`,
    )
    .bind(...values, limit)
    .all<TransactionRow>();
  return results;
}

export async function upsertSyncState(db: D1Database, transactionId: string, channel: Channel): Promise<void> {
  await db
    .prepare('INSERT OR IGNORE INTO sync_state (transaction_id, channel, updated_at) VALUES (?, ?, ?)')
    .bind(transactionId, channel, nowIso())
    .run();
}

export async function insertMissingSyncRows(db: D1Database, channel: Channel, nowIso: string): Promise<number> {
  const { meta } = await db
    .prepare(
      `INSERT OR IGNORE INTO sync_state (transaction_id, channel, updated_at)
       SELECT t.id, ?1, ?2 FROM transactions t
       WHERE NOT EXISTS (SELECT 1 FROM sync_state s WHERE s.transaction_id = t.id AND s.channel = ?1)`,
    )
    .bind(channel, nowIso)
    .run();
  return meta.changes;
}

export async function listSyncToRetry(
  db: D1Database,
  channels: Channel[],
  maxAttempts: number,
  limit: number,
): Promise<SyncStateRow[]> {
  if (channels.length === 0) return [];
  const { results } = await db
    .prepare(
      `SELECT * FROM sync_state
       WHERE status = 'pending' AND channel IN (${placeholders(channels.length)}) AND attempts < ?
       ORDER BY updated_at, transaction_id LIMIT ?`,
    )
    .bind(...channels, maxAttempts, limit)
    .all<SyncStateRow>();
  return results;
}

export async function markSync(
  db: D1Database,
  transactionId: string,
  channel: Channel,
  r: { status: SyncStatus; remoteId?: string; error?: string; attempts: number },
): Promise<void> {
  await db
    .prepare(
      `UPDATE sync_state
       SET status = ?, attempts = ?, remote_id = COALESCE(?, remote_id), last_error = ?, updated_at = ?
       WHERE transaction_id = ? AND channel = ?`,
    )
    .bind(r.status, r.attempts, r.remoteId ?? null, r.error ?? null, nowIso(), transactionId, channel)
    .run();
}

export async function getSetting(db: D1Database, key: string): Promise<string | null> {
  return db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<string>('value');
}

export async function setSetting(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value')
    .bind(key, value)
    .run();
}
