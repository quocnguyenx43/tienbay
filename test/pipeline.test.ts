import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as db from '../src/db';
import type { MessageRow, TransactionRow } from '../src/types';
import { fakeAi, makeEnv, resetDb } from './helpers';

vi.mock('../src/images', () => ({ getImage: vi.fn() }));
vi.mock('../src/sync/index', () => ({ syncTransaction: vi.fn() }));

// The Worker entry can load src/ before the mocks are registered, so import a fresh copy.
vi.resetModules();
const { getImage } = await import('../src/images');
const { processMessage } = await import('../src/pipeline');
const { syncTransaction } = await import('../src/sync/index');

const { DB } = makeEnv();
const MODEL = '@cf/google/gemma-4-26b-a4b-it';

beforeEach(async () => {
  await resetDb();
  vi.mocked(syncTransaction).mockReset();
  vi.mocked(getImage).mockReset().mockResolvedValue({ bytes: new ArrayBuffer(3), contentType: 'image/jpeg' });
});

const message = (over: Partial<MessageRow> = {}): MessageRow => ({
  id: 'msg_1',
  received_at: '2026-12-24T05:32:00.000Z',
  kind: 'text',
  app: 'Techcombank',
  title: null,
  body: 'TK 1903xxxx8 -250,000VND luc 12:31 24/12. ND: NGUYEN A chuyen tien an trua',
  image_key: null,
  content_hash: 'hash',
  status: 'pending',
  attempts: 0,
  error: null,
  model: null,
  transaction_id: null,
  ...over,
});

const screenshot = (over: Partial<MessageRow> = {}) =>
  message({ id: 'msg_img', kind: 'image', image_key: 'img/msg_img', body: null, ...over });

function envAnswering(over: Record<string, unknown> = {}) {
  const output = { is_transaction: true, bank: 'TCB', direction: 'out', amount: 250000, confidence: 0.9, ...over };
  return makeEnv({ AI: fakeAi(async () => ({ response: JSON.stringify(output) })) });
}

async function run(row: MessageRow, env = envAnswering({ occurred_at: '2026-12-24T12:31:00' })) {
  await db.insertMessage(DB, row);
  await processMessage(env, row.id);
  return (await db.getMessage(DB, row.id))!;
}

const transactions = async () => (await DB.prepare('SELECT * FROM transactions').all<TransactionRow>()).results;

describe('processMessage', () => {
  it('stores a transaction and syncs it', async () => {
    const row = await run(message({ status: 'failed', attempts: 1, error: 'old' }));
    const [tx] = await transactions();
    expect(row).toMatchObject({ status: 'parsed', attempts: 2, model: MODEL, error: null, transaction_id: tx.id });
    expect(tx).toMatchObject({
      message_id: 'msg_1',
      occurred_at: '2026-12-24T05:31:00.000Z',
      amount: 250000,
      source_kind: 'text',
      needs_review: 0,
      image_key: null,
    });
    expect(vi.mocked(syncTransaction).mock.calls[0][1]).toBe(tx.id);
  });

  it('flags a low confidence and keeps the image', async () => {
    await run(screenshot(), envAnswering({ confidence: 0.59 }));
    expect((await transactions())[0]).toMatchObject({ needs_review: 1, source_kind: 'image', image_key: 'img/msg_img' });
  });

  it('ignores a message that is not a transaction', async () => {
    const env = makeEnv({ AI: fakeAi(async () => ({ response: '{"is_transaction": false}' })) });
    const row = await run(message({ body: 'Ma OTP cua ban la 123456' }), env);
    expect(row).toMatchObject({ status: 'ignored', attempts: 1, model: MODEL, transaction_id: null });
    expect(await transactions()).toEqual([]);
    expect(syncTransaction).not.toHaveBeenCalled();
  });

  it('marks a parse error as failed, up to the attempt limit', async () => {
    const env = makeEnv();
    let row = await run(message(), env);
    expect(row).toMatchObject({ status: 'failed', attempts: 1, model: MODEL });
    expect(row.error).toMatch(/^AI call failed/);
    for (let i = 0; i < 4; i++) await processMessage(env, 'msg_1');
    row = (await db.getMessage(DB, 'msg_1'))!;
    expect(row.attempts).toBe(3);
    expect(env.AI.run).toHaveBeenCalledTimes(3);
  });

  it.each(['parsed', 'ignored', 'duplicate'] as const)('leaves a %s message alone', async (status) => {
    const env = envAnswering();
    expect(await run(message({ status }), env)).toEqual(message({ status }));
    expect(env.AI.run).not.toHaveBeenCalled();
  });

  it('keeps the message parsed when the sync throws', async () => {
    vi.mocked(syncTransaction).mockRejectedValue(new Error('sheets down'));
    expect(await run(message())).toMatchObject({ status: 'parsed', error: null });
  });

  it('does not throw for a missing message or a broken database', async () => {
    await expect(processMessage(makeEnv(), 'msg_none')).resolves.toBeUndefined();
    const broken = { prepare: () => { throw new Error('D1 down'); } } as unknown as D1Database;
    await expect(processMessage(makeEnv({ DB: broken }), 'msg_1')).resolves.toBeUndefined();
  });

  it('marks the message failed when the insert fails, then recovers', async () => {
    const failing = {
      prepare: (sql: string) => {
        if (sql.includes('INSERT INTO transactions')) throw new Error('D1 down');
        return DB.prepare(sql);
      },
    } as unknown as D1Database;
    const env = { ...envAnswering(), DB: failing };
    const row = await run(message(), env);
    expect(row).toMatchObject({ status: 'failed', attempts: 1, model: MODEL, error: 'processing failed' });
    await processMessage(envAnswering(), 'msg_1');
    expect((await db.getMessage(DB, 'msg_1'))!.status).toBe('parsed');
  });

  it('does not insert a second transaction for the same message', async () => {
    await run(message());
    await db.updateMessage(DB, 'msg_1', { status: 'failed', transaction_id: null });
    const env = envAnswering();
    await processMessage(env, 'msg_1');
    expect(await transactions()).toHaveLength(1);
    expect(env.AI.run).not.toHaveBeenCalled();
    expect((await db.getMessage(DB, 'msg_1'))!.status).toBe('parsed');
  });
});

describe('merge', () => {
  it('attaches a screenshot to the text transaction', async () => {
    const first = await run(message());
    vi.mocked(syncTransaction).mockClear();
    const second = await run(screenshot());
    const all = await transactions();
    expect(all).toHaveLength(1);
    expect(all[0].image_key).toBe('img/msg_img');
    expect(second).toMatchObject({ status: 'parsed', attempts: 1, transaction_id: first.transaction_id });
    expect(syncTransaction).not.toHaveBeenCalled();
  });

  it('merges a text message into a screenshot transaction', async () => {
    const first = await run(screenshot());
    const second = await run(message());
    expect(second.transaction_id).toBe(first.transaction_id);
    expect((await transactions())[0].image_key).toBe('img/msg_img');
  });

  it('keeps the first image', async () => {
    await run(message());
    await run(screenshot());
    await run(screenshot({ id: 'msg_img2', image_key: 'img/msg_img2' }));
    expect((await transactions()).map((tx) => tx.image_key)).toEqual(['img/msg_img']);
  });

  it.each([
    ['the same kind', message({ id: 'msg_2' }), {}],
    ['another amount', screenshot(), { amount: 250001 }],
    ['another direction', screenshot(), { direction: 'in' }],
    ['a time outside the window', screenshot(), { occurred_at: '2026-12-24T12:42:00' }],
  ])('does not merge %s', async (_name, second, over) => {
    await run(message());
    await run(second, envAnswering({ occurred_at: '2026-12-24T12:31:00', ...over }));
    expect(await transactions()).toHaveLength(2);
  });

  it('merges at the edge of the window', async () => {
    await run(message());
    await run(screenshot(), envAnswering({ occurred_at: '2026-12-24T12:41:00' }));
    expect(await transactions()).toHaveLength(1);
  });
});
