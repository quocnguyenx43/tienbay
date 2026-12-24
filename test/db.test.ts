import { beforeEach, describe, expect, it } from 'vitest';
import * as db from '../src/db';
import type { MessageRow, TransactionRow } from '../src/types';
import { makeEnv, resetDb } from './helpers';

const { DB } = makeEnv();

const message = (over: Partial<MessageRow> = {}): MessageRow => ({
  id: 'msg_1',
  received_at: '2026-12-24T05:00:00.000Z',
  kind: 'text',
  app: 'Bank',
  title: null,
  body: 'body',
  image_key: null,
  content_hash: 'hash',
  status: 'pending',
  attempts: 0,
  error: null,
  model: null,
  transaction_id: null,
  ...over,
});

const transaction = (over: Partial<TransactionRow> = {}): TransactionRow => ({
  id: 'tx_1',
  message_id: 'msg_1',
  occurred_at: '2026-12-24T05:00:00.000Z',
  bank: 'TCB',
  account_tail: null,
  direction: 'out',
  amount: 250000,
  balance: null,
  counterparty: 'SHOP ABC',
  memo: 'an trua',
  category: 'Food',
  confidence: 0.9,
  needs_review: 0,
  source_kind: 'text',
  image_key: null,
  created_at: '2026-12-24T05:00:00.000Z',
  ...over,
});

beforeEach(resetDb);

describe('messages', () => {
  it('inserts and reads', async () => {
    await db.insertMessage(DB, message());
    expect(await db.getMessage(DB, 'msg_1')).toEqual(message());
    expect(await db.getMessage(DB, 'msg_none')).toBeNull();
  });

  it('finds a recent message by hash and skips duplicates', async () => {
    await db.insertMessage(DB, message());
    await db.insertMessage(DB, message({ id: 'msg_2', received_at: '2026-12-24T05:05:00.000Z', status: 'duplicate' }));
    expect((await db.findRecentMessageByHash(DB, 'hash', '2026-12-24T04:55:00.000Z'))?.id).toBe('msg_1');
    expect(await db.findRecentMessageByHash(DB, 'hash', '2026-12-24T05:01:00.000Z')).toBeNull();
    expect(await db.findRecentMessageByHash(DB, 'other', '2026-12-24T04:55:00.000Z')).toBeNull();
  });

  it('updates known columns only', async () => {
    await db.insertMessage(DB, message());
    await db.updateMessage(DB, 'msg_1', { status: 'failed', attempts: 1, error: 'bad', model: undefined });
    await db.updateMessage(DB, 'msg_1', {});
    expect(await db.getMessage(DB, 'msg_1')).toEqual(message({ status: 'failed', attempts: 1, error: 'bad' }));
    await expect(db.updateMessage(DB, 'msg_1', { 'status = 1 --': 'x' } as never)).rejects.toThrow('unknown column');
  });

  it('lists messages to retry, oldest first', async () => {
    await db.insertMessage(DB, message({ id: 'msg_new', received_at: '2026-12-24T07:00:00.000Z' }));
    await db.insertMessage(DB, message({ id: 'msg_old', status: 'failed', attempts: 2 }));
    await db.insertMessage(DB, message({ id: 'msg_spent', status: 'failed', attempts: 3 }));
    await db.insertMessage(DB, message({ id: 'msg_done', status: 'parsed' }));
    expect((await db.listMessagesToRetry(DB, 3, 10)).map((row) => row.id)).toEqual(['msg_old', 'msg_new']);
    expect(await db.listMessagesToRetry(DB, 3, 1)).toHaveLength(1);
  });
});

describe('transactions', () => {
  it('inserts, reads and sets the image', async () => {
    await db.insertTransaction(DB, transaction());
    await db.setTransactionImage(DB, 'tx_1', 'img/msg_2');
    expect(await db.getTransaction(DB, 'tx_1')).toEqual(transaction({ image_key: 'img/msg_2' }));
    expect(await db.getTransaction(DB, 'tx_none')).toBeNull();
  });

  it('finds a merge candidate of the other source kind, preferring one without an image', async () => {
    await db.insertTransaction(DB, transaction({ image_key: 'img/a', occurred_at: '2026-12-24T05:02:00.000Z' }));
    await db.insertTransaction(DB, transaction({ id: 'tx_2' }));
    const find = (amount: number, kind: 'text' | 'image') =>
      db.findMergeCandidate(DB, 'out', amount, '2026-12-24T04:50:00.000Z', '2026-12-24T05:10:00.000Z', kind);
    expect((await find(250000, 'text'))?.id).toBe('tx_2');
    expect(await find(250000, 'image')).toBeNull();
    expect(await find(1, 'text')).toBeNull();
  });

  it('filters and orders the list', async () => {
    await db.insertTransaction(DB, transaction());
    await db.insertTransaction(
      DB,
      transaction({
        id: 'tx_2',
        occurred_at: '2026-12-25T05:00:00.000Z',
        direction: 'in',
        bank: 'VCB',
        category: 'Income',
        counterparty: null,
        memo: '100% salary of a very long description that is over fifty bytes in total',
      }),
    );
    const ids = async (filter: Parameters<typeof db.listTransactions>[1]) =>
      (await db.listTransactions(DB, filter)).map((row) => row.id);
    expect(await ids({})).toEqual(['tx_2', 'tx_1']);
    expect(await ids({ from: '2026-12-25T05:00:00.000Z' })).toEqual(['tx_2']);
    expect(await ids({ to: '2026-12-25T05:00:00.000Z' })).toEqual(['tx_1']);
    expect(await ids({ category: 'Food' })).toEqual(['tx_1']);
    expect(await ids({ direction: 'in' })).toEqual(['tx_2']);
    expect(await ids({ bank: 'TCB' })).toEqual(['tx_1']);
    expect(await ids({ query: 'shop' })).toEqual(['tx_1']);
    expect(await ids({ query: '100%' })).toEqual(['tx_2']);
    expect(await ids({ query: '%' })).toEqual(['tx_2']);
    expect(await ids({ query: 'salary of a very long description that is over fifty bytes' })).toEqual(['tx_2']);
    expect(await ids({ query: "' OR 1=1 --" })).toEqual([]);
    expect(await ids({ limit: 1 })).toEqual(['tx_2']);
  });
});

describe('sync_state', () => {
  const rows = async () => (await DB.prepare('SELECT * FROM sync_state ORDER BY transaction_id, channel').all()).results;

  it('upserts once and marks the result', async () => {
    await db.upsertSyncState(DB, 'tx_1', 'sheets');
    await db.markSync(DB, 'tx_1', 'sheets', { status: 'pending', attempts: 1, error: 'timeout' });
    await db.upsertSyncState(DB, 'tx_1', 'sheets');
    expect(await rows()).toMatchObject([{ status: 'pending', attempts: 1, last_error: 'timeout', remote_id: null }]);
    await db.markSync(DB, 'tx_1', 'sheets', { status: 'done', attempts: 2, remoteId: 'r1' });
    expect(await rows()).toMatchObject([{ status: 'done', attempts: 2, last_error: null, remote_id: 'r1' }]);
  });

  it('inserts missing rows for one channel', async () => {
    await db.insertTransaction(DB, transaction());
    await db.insertTransaction(DB, transaction({ id: 'tx_2' }));
    await db.upsertSyncState(DB, 'tx_1', 'notion');
    const now = '2026-12-24T06:00:00.000Z';
    expect(await db.insertMissingSyncRows(DB, 'notion', now)).toBe(1);
    expect(await db.insertMissingSyncRows(DB, 'notion', now)).toBe(0);
    expect(await rows()).toHaveLength(2);
  });

  it('lists pending rows of the given channels', async () => {
    await db.upsertSyncState(DB, 'tx_1', 'sheets');
    await db.upsertSyncState(DB, 'tx_1', 'notion');
    await db.upsertSyncState(DB, 'tx_2', 'sheets');
    await db.markSync(DB, 'tx_2', 'sheets', { status: 'done', attempts: 1 });
    expect(await db.listSyncToRetry(DB, ['sheets'], 5, 10)).toMatchObject([{ transaction_id: 'tx_1' }]);
    expect(await db.listSyncToRetry(DB, ['sheets', 'notion'], 5, 10)).toHaveLength(2);
    expect(await db.listSyncToRetry(DB, ['sheets', 'notion'], 0, 10)).toEqual([]);
    expect(await db.listSyncToRetry(DB, [], 5, 10)).toEqual([]);
  });
});

describe('settings', () => {
  it('sets, overwrites and reads', async () => {
    expect(await db.getSetting(DB, 'k')).toBeNull();
    await db.setSetting(DB, 'k', 'a');
    await db.setSetting(DB, 'k', 'b');
    expect(await db.getSetting(DB, 'k')).toBe('b');
  });
});
