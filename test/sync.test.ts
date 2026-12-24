import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { insertTransaction, setSetting } from '../src/db';
import { activeChannels, buildPayload, retrySync, syncTransaction } from '../src/sync';
import type { SyncStateRow, TransactionRow } from '../src/types';
import { makeEnv, resetDb } from './helpers';

const HOOK = 'https://script.google.com/macros/s/abc/exec';
const sheetsOn = { SHEETS_WEBHOOK_URL: HOOK, SHEETS_SECRET: 'sheet-secret' };
const notionOn = { NOTION_TOKEN: 'ntn_token', NOTION_PAGE_ID: 'page-1' };

const tx = (over: Partial<TransactionRow> = {}): TransactionRow => ({
  id: 'tx_1',
  message_id: 'msg_1',
  occurred_at: '2026-12-24T05:31:00.000Z',
  bank: 'TCB',
  account_tail: null,
  direction: 'out',
  amount: 250000,
  balance: null,
  counterparty: null,
  memo: 'an trua',
  category: 'Food',
  confidence: 0.9,
  needs_review: 0,
  source_kind: 'text',
  image_key: null,
  created_at: '2026-01-01T00:00:00.000Z',
  ...over,
});

const { DB } = makeEnv();
const rows = async () =>
  (await DB.prepare('SELECT * FROM sync_state ORDER BY transaction_id, channel').all<SyncStateRow>()).results;

// Sheets succeeds or fails as asked; Notion always succeeds.
function mockNetwork(sheets: () => Response | Promise<Response> = () => Response.json({ ok: true })) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = String(input);
    if (url === HOOK) return sheets();
    if (url.endsWith('/databases')) return Response.json({ id: 'db-1', data_sources: [{ id: 'ds-1' }] });
    if (url.endsWith('/query')) return Response.json({ results: [] });
    return Response.json({ id: 'page-9' });
  });
}

beforeEach(async () => {
  await resetDb();
  await insertTransaction(DB, tx());
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('activeChannels', () => {
  it('needs both values of a channel', () => {
    expect(activeChannels(makeEnv())).toEqual([]);
    expect(activeChannels(makeEnv({ SHEETS_WEBHOOK_URL: HOOK, SHEETS_SECRET: '', NOTION_TOKEN: 't' }))).toEqual([]);
    expect(activeChannels(makeEnv({ ...sheetsOn, ...notionOn }))).toEqual(['sheets', 'notion']);
  });
});

describe('buildPayload', () => {
  it('uses local time and no image by default', async () => {
    expect(await buildPayload(makeEnv(), tx())).toEqual({
      id: 'tx_1',
      time: '2026-12-24T12:31:00+07:00',
      bank: 'TCB',
      direction: 'out',
      amount: 250000,
      balance: null,
      counterparty: null,
      memo: 'an trua',
      category: 'Food',
      image: null,
    });
  });

  it('adds the signed link only when app_url is known', async () => {
    const withImage = tx({ image_key: 'img/msg_7' });
    expect((await buildPayload(makeEnv(), withImage)).image).toBeNull();
    await setSetting(DB, 'app_url', 'https://t.example');
    expect((await buildPayload(makeEnv(), withImage)).image).toMatch(/^https:\/\/t\.example\/img\/msg_7\?sig=[0-9a-f]{64}$/);
  });
});

describe('syncTransaction', () => {
  it('does nothing without a channel', async () => {
    const fetchSpy = mockNetwork();
    await syncTransaction(makeEnv(), 'tx_1');
    expect(await retrySync(makeEnv(), 10)).toEqual({ done: 0, failed: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await rows()).toEqual([]);
  });

  it('pushes each channel once and does not resend a done row', async () => {
    const fetchSpy = mockNetwork();
    const env = makeEnv({ ...sheetsOn, ...notionOn });
    await syncTransaction(env, 'tx_1');
    expect(await rows()).toMatchObject([
      { channel: 'notion', status: 'done', attempts: 1, remote_id: 'page-9', last_error: null },
      { channel: 'sheets', status: 'done', attempts: 1, last_error: null },
    ]);
    fetchSpy.mockClear();
    await syncTransaction(env, 'tx_1');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('keeps one channel going when the other fails', async () => {
    mockNetwork(() => Promise.reject(new Error(`boom ${HOOK}`)));
    await expect(syncTransaction(makeEnv({ ...sheetsOn, ...notionOn }), 'tx_1')).resolves.toBeUndefined();
    expect(await rows()).toMatchObject([
      { channel: 'notion', status: 'done', attempts: 1 },
      { channel: 'sheets', status: 'pending', attempts: 1, last_error: 'Sheets: network error' },
    ]);
  });

  it('marks the row when the payload cannot be built', async () => {
    const fetchSpy = mockNetwork();
    await syncTransaction(makeEnv({ ...sheetsOn, TIMEZONE: 'Not/AZone' }), 'tx_1');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await rows()).toMatchObject([{ attempts: 1, status: 'pending', last_error: 'sync failed before a reply' }]);
  });

  it('never throws and ignores an unknown transaction', async () => {
    await syncTransaction(makeEnv(sheetsOn), 'tx_none');
    expect(await rows()).toEqual([]);
    const broken = makeEnv({ ...sheetsOn, DB: {} as D1Database });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(syncTransaction(broken, 'tx_1')).resolves.toBeUndefined();
    await expect(retrySync(broken, 5)).resolves.toEqual({ done: 0, failed: 0 });
  });
});

describe('retrySync', () => {
  it('sets failed on the fifth failure and then stops', async () => {
    const fetchSpy = mockNetwork(() => Response.json({ ok: false, error: 'x'.repeat(500) }));
    const env = makeEnv(sheetsOn);
    for (let attempt = 1; attempt <= 5; attempt++) {
      expect(await retrySync(env, 10)).toEqual({ done: 0, failed: 1 });
      const [row] = await rows();
      expect(row).toMatchObject({ attempts: attempt, status: attempt < 5 ? 'pending' : 'failed' });
      expect(row.last_error).toHaveLength(300);
    }
    fetchSpy.mockClear();
    expect(await retrySync(env, 10)).toEqual({ done: 0, failed: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('backfills a channel turned on later and respects the limit across channels', async () => {
    mockNetwork();
    await insertTransaction(DB, tx({ id: 'tx_2' }));
    await syncTransaction(makeEnv(sheetsOn), 'tx_1');
    const env = makeEnv({ ...sheetsOn, ...notionOn });
    expect(await retrySync(env, 2)).toEqual({ done: 2, failed: 0 });
    expect(await rows()).toHaveLength(4);
    expect((await rows()).filter((row) => row.status === 'done')).toHaveLength(3);
    expect(await retrySync(env, 2)).toEqual({ done: 1, failed: 0 });
  });

  it('leaves a fresh first push to the ingest path', async () => {
    const fetchSpy = mockNetwork();
    const env = makeEnv(sheetsOn);
    await DB.prepare('DELETE FROM transactions').run();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-24T06:00:00.000Z'));
    await insertTransaction(DB, tx({ id: 'tx_fresh', created_at: '2026-12-24T05:58:00.001Z' }));
    expect(await retrySync(env, 10)).toEqual({ done: 0, failed: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();

    // The fresh row is first in the queue but must not use up the limit.
    await insertTransaction(DB, tx({ id: 'tx_old', created_at: '2026-12-24T05:58:00.000Z' }));
    expect(await retrySync(env, 1)).toEqual({ done: 1, failed: 0 });
    expect((await rows()).map((row) => row.status)).toEqual(['pending', 'done']);
  });

  it('retries a fresh row that already has an attempt', async () => {
    mockNetwork(() => Response.json({ ok: false, error: 'no' }));
    const env = makeEnv(sheetsOn);
    await DB.prepare('UPDATE transactions SET created_at = ?').bind(new Date().toISOString()).run();
    await syncTransaction(env, 'tx_1');
    expect(await retrySync(env, 10)).toEqual({ done: 0, failed: 1 });
  });

  it('asks Notion for an existing page on every retry but not on the first push', async () => {
    const env = makeEnv(notionOn);
    const fetchSpy = mockNetwork();
    const queries = () => fetchSpy.mock.calls.filter(([input]) => String(input).endsWith('/query')).length;
    await syncTransaction(env, 'tx_1');
    expect(queries()).toBe(0);
    await DB.prepare('DELETE FROM sync_state').run();
    fetchSpy.mockClear();
    expect(await retrySync(env, 10)).toEqual({ done: 1, failed: 0 });
    expect(queries()).toBe(1);
    expect(await rows()).toMatchObject([{ attempts: 1 }]);
  });
});
