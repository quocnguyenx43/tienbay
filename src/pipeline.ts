import { findMergeCandidate, getMessage, insertTransaction, setTransactionImage, updateMessage } from './db';
import type { Env } from './env';
import { newId } from './lib/crypto';
import { nowIso } from './lib/time';
import { parseMessage } from './parse';
import { syncTransaction } from './sync/index';
import type { MessageRow, ParsedTransaction } from './types';

export const MAX_PARSE_ATTEMPTS = 3;
const MERGE_WINDOW_MIN = 10;
const REVIEW_CONFIDENCE = 0.6;

export async function processMessage(env: Env, messageId: string): Promise<void> {
  let counted = false;
  try {
    const msg = await getMessage(env.DB, messageId);
    if (!msg || (msg.status !== 'pending' && msg.status !== 'failed') || msg.attempts >= MAX_PARSE_ATTEMPTS) return;

    // A transaction can exist when an earlier run failed before it marked the message.
    const existing = await env.DB.prepare('SELECT id FROM transactions WHERE message_id = ?')
      .bind(msg.id)
      .first<string>('id');
    if (existing) {
      await updateMessage(env.DB, msg.id, { status: 'parsed', transaction_id: existing, error: null });
      return;
    }

    const result = await parseMessage(env, msg);
    await updateMessage(env.DB, msg.id, { attempts: msg.attempts + 1, model: result.model });
    counted = true;

    if (result.kind === 'not_transaction') {
      await updateMessage(env.DB, msg.id, { status: 'ignored', error: null });
    } else if (result.kind === 'error') {
      await updateMessage(env.DB, msg.id, { status: 'failed', error: result.error.slice(0, 300) });
    } else {
      await storeTransaction(env, msg, result.tx);
    }
  } catch (error) {
    console.error('processMessage failed', messageId, error instanceof Error ? error.name : 'unknown');
    // Without this, a message that used its last attempt stays pending and no alert counts it.
    if (counted) {
      await updateMessage(env.DB, messageId, { status: 'failed', error: 'processing failed' }).catch(() => {});
    }
  }
}

async function storeTransaction(env: Env, msg: MessageRow, tx: ParsedTransaction): Promise<void> {
  const at = Date.parse(tx.occurred_at);
  const windowMs = MERGE_WINDOW_MIN * 60_000;
  const match = await findMergeCandidate(
    env.DB,
    tx.direction,
    tx.amount,
    new Date(at - windowMs).toISOString(),
    new Date(at + windowMs).toISOString(),
    msg.kind === 'image' ? 'text' : 'image',
  );
  if (match) {
    if (msg.image_key && !match.image_key) await setTransactionImage(env.DB, match.id, msg.image_key);
    await updateMessage(env.DB, msg.id, { status: 'parsed', transaction_id: match.id, error: null });
    return;
  }

  const id = newId('tx');
  await insertTransaction(env.DB, {
    id,
    message_id: msg.id,
    occurred_at: tx.occurred_at,
    bank: tx.bank,
    account_tail: tx.account_tail,
    direction: tx.direction,
    amount: tx.amount,
    balance: tx.balance,
    counterparty: tx.counterparty,
    memo: tx.memo,
    category: tx.category,
    confidence: tx.confidence,
    needs_review: tx.confidence < REVIEW_CONFIDENCE ? 1 : 0,
    source_kind: msg.kind,
    image_key: msg.image_key,
    created_at: nowIso(),
  });
  await updateMessage(env.DB, msg.id, { status: 'parsed', transaction_id: id, error: null });
  try {
    await syncTransaction(env, id);
  } catch (error) {
    // The message stays parsed; the cron retries the sync.
    console.error('sync failed', id, error instanceof Error ? error.name : 'unknown');
  }
}
