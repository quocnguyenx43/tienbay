import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as db from '../src/db';
import type { Env } from '../src/env';
import type { MessageRow } from '../src/types';
import { makeEnv, resetDb } from './helpers';

vi.mock('../src/pipeline', () => ({ processMessage: vi.fn() }));
vi.mock('../src/sync/index', () => ({ retrySync: vi.fn() }));

// The Worker entry loads cron.ts before the mocks exist, so load a fresh copy.
vi.resetModules();
const { handleScheduled } = await import('../src/cron');
const { processMessage } = await import('../src/pipeline');
const { retrySync } = await import('../src/sync/index');

const env = makeEnv({ TELEGRAM_BOT_TOKEN: 'bot-token', TELEGRAM_CHAT_ID: '42' });
const { DB } = env;

// 20:00, 21:00 and 22:00 on 2026-12-24 in Asia/Ho_Chi_Minh.
const H20 = Date.parse('2026-12-24T13:00:00.000Z');
const H21 = Date.parse('2026-12-24T14:00:00.000Z');
const H22 = Date.parse('2026-12-24T15:00:00.000Z');
const NEXT_DAY_H21 = Date.parse('2026-12-25T14:00:00.000Z');

let sent: string[] = [];
let telegramOk = true;

const addMessage = (id: string, over: Partial<MessageRow> = {}) =>
  db.insertMessage(DB, {
    id,
    received_at: '2026-12-24T05:00:00.000Z',
    kind: 'text',
    app: null,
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

const addFailedSync = async (error: string, updatedAt = '2026-12-24T05:00:00.000Z', id = 'tx_1') => {
  await db.upsertSyncState(DB, id, 'sheets');
  await db.markSync(DB, id, 'sheets', { status: 'failed', attempts: 5, error });
  // markSync stamps the real clock, so set the time that the test needs.
  await DB.prepare('UPDATE sync_state SET updated_at = ? WHERE transaction_id = ?').bind(updatedAt, id).run();
};

const DAY = 86_400_000;
// The time `ms` before H20.
const beforeH20 = (ms: number) => new Date(H20 - ms).toISOString();

const reports = () => sent.filter((text) => text.startsWith('<b>tienbay'));
const alerts = () => sent.filter((text) => text.includes('Last error:'));

// A database that fails on the statements that hold `part`.
const brokenDb = (part: string): Env['DB'] =>
  ({
    prepare: (sql: string) => {
      if (sql.includes(part)) throw new Error('db down');
      return DB.prepare(sql);
    },
    batch: DB.batch.bind(DB),
  }) as unknown as D1Database;

beforeEach(async () => {
  await resetDb();
  sent = [];
  telegramOk = true;
  vi.mocked(processMessage).mockReset().mockResolvedValue(undefined);
  vi.mocked(retrySync).mockReset().mockResolvedValue({ done: 0, failed: 0 });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
    sent.push(JSON.parse(init?.body as string).text);
    return Response.json({ ok: telegramOk });
  });
});

afterEach(() => vi.restoreAllMocks());

describe('retries', () => {
  it('parses at most 5 messages and retries the sync', async () => {
    for (let i = 1; i <= 7; i++) await addMessage(`msg_${i}`);
    await addMessage('msg_0_spent', { status: 'failed', attempts: 3 });
    await handleScheduled(env, H20);
    expect(vi.mocked(processMessage).mock.calls.map((call) => call[1])).toEqual([
      'msg_1',
      'msg_2',
      'msg_3',
      'msg_4',
      'msg_5',
    ]);
    expect(vi.mocked(retrySync).mock.calls[0][1]).toBe(15);
  });

  it('leaves a fresh pending message to the ingest request', async () => {
    await addMessage('msg_fresh', { received_at: beforeH20(119_999) });
    await addMessage('msg_old', { received_at: beforeH20(120_000) });
    await addMessage('msg_failed', { received_at: beforeH20(1000), status: 'failed', attempts: 1 });
    await handleScheduled(env, H20);
    expect(vi.mocked(processMessage).mock.calls.map((call) => call[1])).toEqual(['msg_old', 'msg_failed']);
  });

  it('fills the cap from eligible messages only', async () => {
    for (let i = 1; i <= 8; i++) await addMessage(`msg_fresh_${i}`, { received_at: beforeH20(60_000) });
    // Newer than the fresh ones, so they come after them in the queue.
    for (let i = 1; i <= 6; i++) {
      await addMessage(`msg_failed_${i}`, { received_at: beforeH20(1000 - i), status: 'failed', attempts: 1 });
    }
    await handleScheduled(env, H20);
    expect(vi.mocked(processMessage).mock.calls.map((call) => call[1])).toEqual(
      [1, 2, 3, 4, 5].map((i) => `msg_failed_${i}`),
    );
  });

  it('runs the steps in order', async () => {
    const order: string[] = [];
    await addMessage('msg_1', { status: 'failed', attempts: 1, error: 'bad' });
    vi.mocked(processMessage).mockImplementation(async () => void order.push('parse'));
    vi.mocked(retrySync).mockImplementation(async () => {
      order.push('sync');
      return { done: 0, failed: 0 };
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      order.push(JSON.parse(init?.body as string).text.startsWith('<b>') ? 'report' : 'alert');
      return Response.json({ ok: true });
    });
    await handleScheduled(env, H21);
    expect(order).toEqual(['parse', 'sync', 'alert', 'report']);
  });
});

describe('failures', () => {
  it('runs every step when the first two fail', async () => {
    await addMessage('msg_1', { status: 'failed', attempts: 1, error: 'bad' });
    vi.mocked(processMessage).mockRejectedValue(new Error('parse down'));
    vi.mocked(retrySync).mockRejectedValue(new Error('sync down'));
    await expect(handleScheduled(env, H21)).resolves.toBeUndefined();
    expect(retrySync).toHaveBeenCalledOnce();
    expect(alerts()).toHaveLength(1);
    expect(reports()).toHaveLength(1);
  });

  it('sends the report when the alerts fail', async () => {
    await handleScheduled({ ...env, DB: brokenDb('AS error') }, H21);
    expect(reports()).toHaveLength(1);
  });

  it('does not throw when the database is down or the time is not valid', async () => {
    await expect(handleScheduled({ ...env, DB: brokenDb('') }, H21)).resolves.toBeUndefined();
    await expect(handleScheduled(env, Number.NaN)).resolves.toBeUndefined();
    expect(retrySync).toHaveBeenCalledTimes(2);
  });
});

describe('daily report', () => {
  it('waits for the report hour and sends once a day', async () => {
    await handleScheduled(env, H20);
    expect(sent).toEqual([]);
    await handleScheduled(env, H21);
    await handleScheduled(env, H21);
    await handleScheduled(env, H22);
    expect(reports()).toHaveLength(1);
    expect(reports()[0]).toContain('<b>tienbay 24/12</b>');
    expect(await db.getSetting(DB, 'last_report_date')).toBe('2026-12-24');
    await handleScheduled(env, NEXT_DAY_H21);
    expect(reports()).toHaveLength(2);
  });

  it('tries again on a later hour when the send failed', async () => {
    telegramOk = false;
    await handleScheduled(env, H21);
    expect(await db.getSetting(DB, 'last_report_date')).toBeNull();
    telegramOk = true;
    await handleScheduled(env, H22);
    expect(sent).toHaveLength(2);
    expect(await db.getSetting(DB, 'last_report_date')).toBe('2026-12-24');
  });

  it('follows REPORT_HOUR', async () => {
    await handleScheduled({ ...env, REPORT_HOUR: '22' }, H21);
    expect(sent).toEqual([]);
    await handleScheduled({ ...env, REPORT_HOUR: '22' }, H22);
    expect(reports()).toHaveLength(1);
  });

  it('sends nothing and sets no date when Telegram is off', async () => {
    await addMessage('msg_1', { status: 'failed', attempts: 3, error: 'bad' });
    await handleScheduled(makeEnv(), H21);
    expect(sent).toEqual([]);
    for (const key of ['last_report_date', 'last_alert_date_parse', 'last_alert_date_sync']) {
      expect(await db.getSetting(DB, key)).toBeNull();
    }
  });
});

describe('alerts', () => {
  it('sends one alert per failure type per local day', async () => {
    await addMessage('msg_1', { status: 'failed', attempts: 3, error: 'no JSON' });
    await handleScheduled(env, H20);
    expect(alerts()).toEqual(['1 message(s) could not be parsed. Last error: no JSON']);

    await addFailedSync('HTTP 500');
    await handleScheduled(env, H20);
    await handleScheduled(env, H20);
    expect(alerts().slice(1)).toEqual(['1 sync(s) failed. Last error: HTTP 500']);

    await addMessage('msg_2', { status: 'failed', attempts: 3, received_at: '2026-12-25T05:00:00.000Z' });
    await addFailedSync('HTTP 502', '2026-12-25T05:00:00.000Z', 'tx_2');
    await handleScheduled(env, NEXT_DAY_H21);
    expect(alerts()).toHaveLength(4);
  });

  it('counts only failures of the last 24 hours', async () => {
    await addMessage('msg_old', { status: 'failed', attempts: 3, error: 'old', received_at: beforeH20(DAY + 1) });
    await addFailedSync('old', beforeH20(DAY + 1));
    await handleScheduled(env, H20);
    expect(alerts()).toEqual([]);

    await addMessage('msg_edge', { status: 'failed', attempts: 3, error: 'edge', received_at: beforeH20(DAY) });
    await addFailedSync('edge', beforeH20(DAY), 'tx_2');
    await handleScheduled(env, H20);
    expect(alerts()).toEqual([
      '1 message(s) could not be parsed. Last error: edge',
      '1 sync(s) failed. Last error: edge',
    ]);
  });

  it('cuts the error to 200 characters and escapes it', async () => {
    await addMessage('msg_1', { status: 'failed', attempts: 3, error: `<a&>${'x'.repeat(300)}` });
    await handleScheduled(env, H20);
    expect(alerts()).toEqual([`1 message(s) could not be parsed. Last error: &lt;a&amp;&gt;${'x'.repeat(196)}`]);
  });

  it('tries again when the send failed', async () => {
    await addMessage('msg_1', { status: 'failed', attempts: 3 });
    telegramOk = false;
    await handleScheduled(env, H20);
    expect(await db.getSetting(DB, 'last_alert_date_parse')).toBeNull();
    telegramOk = true;
    await handleScheduled(env, H20);
    expect(await db.getSetting(DB, 'last_alert_date_parse')).toBe('2026-12-24');
    expect(alerts()[1]).toContain('Last error: unknown');
  });
});
