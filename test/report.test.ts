import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as db from '../src/db';
import { buildDailyReport, buildHealth } from '../src/report';
import type { MessageRow, SyncStatus, TransactionRow } from '../src/types';
import { makeEnv, resetDb } from './helpers';

const env = makeEnv();
const { DB } = env;

// 2026-12-24 in Asia/Ho_Chi_Minh is [2026-12-23T17:00Z, 2026-12-24T17:00Z).
const DATE = '2026-12-24';
const BEFORE = '2026-12-23T16:59:59.999Z';
const FIRST = '2026-12-23T17:00:00.000Z';
const NOON = '2026-12-24T05:00:00.000Z';
const LAST = '2026-12-24T16:59:59.999Z';
const AFTER = '2026-12-24T17:00:00.000Z';

let nextId = 0;

const addMessage = (over: Partial<MessageRow> = {}) =>
  db.insertMessage(DB, {
    id: `msg_${++nextId}`,
    received_at: NOON,
    kind: 'text',
    app: null,
    title: null,
    body: 'body',
    image_key: null,
    content_hash: 'hash',
    status: 'parsed',
    attempts: 1,
    error: null,
    model: null,
    transaction_id: null,
    ...over,
  });

const addTx = (over: Partial<TransactionRow> = {}) =>
  db.insertTransaction(DB, {
    id: `tx_${++nextId}`,
    message_id: 'msg_1',
    occurred_at: NOON,
    bank: 'TCB',
    account_tail: null,
    direction: 'out',
    amount: 1000,
    balance: null,
    counterparty: null,
    memo: null,
    category: 'Food',
    confidence: 0.9,
    needs_review: 0,
    source_kind: 'text',
    image_key: null,
    created_at: NOON,
    ...over,
  });

const addSync = async (id: string, status: SyncStatus, error?: string) => {
  await db.upsertSyncState(DB, id, 'sheets');
  await db.markSync(DB, id, 'sheets', { status, attempts: 1, error });
};

beforeEach(resetDb);
afterEach(() => vi.useRealTimers());

describe('buildHealth', () => {
  it('returns zeros for an empty database', async () => {
    expect(await buildHealth(env, DATE)).toEqual({
      date: DATE,
      received: 0,
      parsed: 0,
      ignored: 0,
      duplicate: 0,
      pending: 0,
      failed: 0,
      failed_total: 0,
      needs_review: 0,
      sync_backlog: 0,
      sync_failed: 0,
      last_message_at: null,
      last_error: null,
    });
  });

  it('counts the local day and the totals', async () => {
    await addMessage({ received_at: BEFORE, status: 'failed', error: 'old error' });
    await addMessage({ received_at: FIRST });
    await addMessage({ status: 'parsed' });
    await addMessage({ status: 'ignored' });
    await addMessage({ status: 'duplicate' });
    await addMessage({ status: 'pending' });
    await addMessage({ received_at: LAST, status: 'failed', error: 'day error' });
    await addMessage({ received_at: AFTER });
    await addTx({ needs_review: 1, created_at: BEFORE });
    await addTx({ needs_review: 1, created_at: FIRST });
    await addTx({ needs_review: 1, created_at: LAST });
    await addTx({ needs_review: 1, created_at: AFTER });
    await addTx({ needs_review: 0 });
    await addSync('tx_a', 'pending');
    await addSync('tx_b', 'pending');
    await addSync('tx_c', 'failed', 'sync error');
    await addSync('tx_d', 'done');

    expect(await buildHealth(env, DATE)).toEqual({
      date: DATE,
      received: 6,
      parsed: 2,
      ignored: 1,
      duplicate: 1,
      pending: 1,
      failed: 1,
      failed_total: 2,
      needs_review: 2,
      sync_backlog: 2,
      sync_failed: 1,
      last_message_at: AFTER,
      last_error: 'day error',
    });
  });

  it('takes the sync error when no message has failed', async () => {
    await addSync('tx_a', 'failed', 'sync error');
    expect((await buildHealth(env, DATE)).last_error).toBe('sync error');
  });

  it('uses today in the configured timezone by default', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(FIRST));
    expect((await buildHealth(env)).date).toBe(DATE);
    expect((await buildHealth(makeEnv({ TIMEZONE: 'UTC' }))).date).toBe('2026-12-23');
  });
});

describe('buildDailyReport', () => {
  it('builds the full report', async () => {
    await addMessage({ received_at: '2026-12-24T13:14:00.000Z' });
    await addMessage({ status: 'ignored' });
    await addTx({ amount: 500000, category: 'Shopping', counterparty: 'SHOPEE', memo: 'order' });
    await addTx({ amount: 250000, category: 'Food', counterparty: 'NGUYEN A', needs_review: 1 });
    await addTx({ amount: 200000, category: 'Food' });
    await addTx({ amount: 300000, category: 'Transport', memo: 'a very long memo that is cut at twenty' });
    await addTx({ amount: 100, category: 'Bills' });
    await addTx({ direction: 'in', amount: 15000000, category: 'Income' });

    expect(await buildDailyReport(env, DATE)).toBe(
      [
        '<b>tienbay 24/12</b>',
        'Out 1.250.100 (5)   In 15.000.000 (1)',
        'Top: Shopping 500.000, Food 450.000, Transport 300.000',
        'Largest: 500.000 SHOPEE, 300.000 a very long memo tha, 250.000 NGUYEN A',
        'Needs review: 1',
        'Health: 2 received, 1 parsed, 1 ignored, 0 failed. Sync backlog 0. Last message 20:14.',
      ].join('\n'),
    );
  });

  it('keeps to the local day', async () => {
    await addTx({ occurred_at: BEFORE, amount: 1 });
    await addTx({ occurred_at: FIRST, amount: 20 });
    await addTx({ occurred_at: LAST, amount: 300 });
    await addTx({ occurred_at: AFTER, amount: 4000 });
    expect(await buildDailyReport(env, DATE)).toContain('Out 320 (2)   In 0 (0)');
  });

  it('says when there is no transaction', async () => {
    expect(await buildDailyReport(env, '2026-01-05')).toBe(
      [
        '<b>tienbay 05/01</b>',
        'No transactions.',
        'Health: 0 received, 0 parsed, 0 ignored, 0 failed. Sync backlog 0. Last message none.',
      ].join('\n'),
    );
  });

  it('adds the day when the last message is from another local day', async () => {
    await addMessage({ received_at: BEFORE });
    expect(await buildDailyReport(env, DATE)).toContain('Last message 23/12 23:59.');
    await addMessage({ received_at: AFTER });
    expect(await buildDailyReport(env, DATE)).toContain('Last message 25/12 00:00.');
  });

  it('leaves out Top and Largest when there is only money in', async () => {
    await addTx({ direction: 'in', amount: 1234567890, category: 'Income' });
    const report = await buildDailyReport(env, DATE);
    expect(report).toContain('Out 0 (0)   In 1.234.567.890 (1)');
    expect(report).not.toContain('Top:');
    expect(report).not.toContain('Largest:');
  });

  it('escapes user text and falls back to the bank', async () => {
    await addTx({ amount: 3, memo: '<b>x</b> & y\nz', category: 'A<&>' });
    await addTx({ amount: 2, counterparty: 'C&D <shop>', category: 'A<&>' });
    await addTx({ amount: 1, bank: 'V<B', category: 'A<&>' });
    const report = await buildDailyReport(env, DATE);
    expect(report).toContain('Top: A&lt;&amp;&gt; 6');
    expect(report).toContain('Largest: 3 &lt;b&gt;x&lt;/b&gt; &amp; y z, 2 C&amp;D &lt;shop&gt;, 1 V&lt;B');
  });
});
