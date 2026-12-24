import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MessageRow, ParseResult } from '../src/types';
import { fakeAi, makeEnv } from './helpers';

vi.mock('../src/images', () => ({ getImage: vi.fn() }));

// The Worker entry can load src/ before the mock is registered, so import a fresh copy.
vi.resetModules();
const { getImage } = await import('../src/images');
const { parseMessage } = await import('../src/parse');

beforeEach(() => vi.mocked(getImage).mockReset());

const MODEL = '@cf/google/gemma-4-26b-a4b-it';
const RECEIVED = '2026-12-24T05:32:00.000Z';

const message = (over: Partial<MessageRow> = {}): MessageRow => ({
  id: 'msg_1',
  received_at: RECEIVED,
  kind: 'text',
  app: 'Techcombank',
  title: 'Biến động số dư',
  body: 'TK 1903xxxx8 -250,000VND lúc 12:31 24/12. SD 4,120,000VND. ND: NGUYEN A chuyển tiền ăn trưa',
  image_key: null,
  content_hash: 'hash',
  status: 'pending',
  attempts: 0,
  error: null,
  model: null,
  transaction_id: null,
  ...over,
});

const answer = (over: Record<string, unknown> = {}) => ({
  is_transaction: true,
  bank: 'tcb',
  account_tail: '8',
  direction: 'out',
  amount: 250000,
  balance: 4120000,
  occurred_at: '2026-12-24T12:31:00',
  counterparty: 'NGUYEN A',
  memo: 'chuyển tiền ăn trưa',
  category: 'Food',
  confidence: 0.9,
  ...over,
});

const chat = (content: string | null) => ({
  choices: [{ index: 0, message: { role: 'assistant', content, reasoning_content: '{"is_transaction": false}' } }],
});

function setup(...outputs: unknown[]) {
  let call = 0;
  const AI = fakeAi(async () => outputs[Math.min(call++, outputs.length - 1)]);
  return { AI, env: makeEnv({ AI }) };
}

async function parsed(over: Record<string, unknown>, msg = message()) {
  const { env } = setup(chat(JSON.stringify(answer(over))));
  const result = await parseMessage(env, msg);
  if (result.kind !== 'transaction') throw new Error(`got ${JSON.stringify(result)}`);
  return result.tx;
}

const errorOf = (result: ParseResult) => (result.kind === 'error' ? result.error : '');

describe('request', () => {
  it('sends the prompt, turns thinking off and does not send response_format', async () => {
    const { AI, env } = setup(chat(JSON.stringify(answer())));
    expect(await parseMessage(env, message())).toEqual({
      kind: 'transaction',
      model: MODEL,
      tx: { ...answer(), bank: 'TCB', occurred_at: '2026-12-24T05:31:00.000Z' },
    });
    const [model, input] = AI.run.mock.calls[0];
    expect(model).toBe(MODEL);
    expect(input).toMatchObject({
      temperature: 0,
      max_completion_tokens: 1024,
      chat_template_kwargs: { enable_thinking: false },
    });
    expect(input.response_format).toBeUndefined();
    expect(input.messages[0].content).toContain('Never guess');
    expect(input.messages[0].content).toContain('Food, Transport');
    expect(input.messages[1].content).toContain('Received at: 2026-12-24T12:32:00+07:00 (Asia/Ho_Chi_Minh)');
    expect(input.messages[1].content).toContain('ăn trưa');
  });

  it('sends only generic fields to another model', async () => {
    const { AI } = setup({ response: '{"is_transaction": false}' });
    const env = makeEnv({ AI, PARSE_MODEL: '@cf/meta/llama-4-scout-17b-16e-instruct' });
    expect(await parseMessage(env, message())).toEqual({ kind: 'not_transaction', model: env.PARSE_MODEL });
    expect(AI.run.mock.calls[0][1].max_tokens).toBe(1024);
    expect(AI.run.mock.calls[0][1].chat_template_kwargs).toBeUndefined();
  });

  it('sends a screenshot as a base64 data URL with the text', async () => {
    const bytes = new Uint8Array(4 * 1024 * 1024).fill(65);
    vi.mocked(getImage).mockResolvedValue({ bytes: bytes.buffer, contentType: 'image/jpeg' });
    const { AI, env } = setup(chat(JSON.stringify(answer())));
    await parseMessage(env, message({ kind: 'image', image_key: 'img/msg_1', body: 'ăn trưa' }));
    const [text, image] = AI.run.mock.calls[0][1].messages[1].content;
    expect(text.text).toContain('ăn trưa');
    expect(image.image_url.url.startsWith('data:image/jpeg;base64,QUFB')).toBe(true);
  });

  it('fails without a model call when the image is gone', async () => {
    vi.mocked(getImage).mockResolvedValue(null);
    const { AI, env } = setup(chat(''));
    const result = await parseMessage(env, message({ kind: 'image', image_key: 'img/msg_1' }));
    expect(result).toEqual({ kind: 'error', error: 'image not found', model: MODEL });
    expect(AI.run).not.toHaveBeenCalled();
  });
});

describe('model output', () => {
  it.each([
    ['OTP', 'Ma OTP cua ban la 123456. Khong chia se cho bat ky ai.'],
    ['promotion', 'Ưu đãi Giáng sinh: hoàn 50.000đ khi nạp điện thoại hôm nay!'],
  ])('reports a %s message as not a transaction', async (_name, body) => {
    const { env } = setup(chat('{"is_transaction": false}'));
    expect((await parseMessage(env, message({ body }))).kind).toBe('not_transaction');
  });

  it('reads an incoming transfer without diacritics', async () => {
    const body = 'VCB: TK 0071xxx555 +15,000,000VND. ND: CONG TY BINH MINH tra luong thang 12';
    const tx = await parsed({ direction: 'IN', amount: '+15,000,000', category: 'income' }, message({ body }));
    expect(tx).toMatchObject({ direction: 'in', amount: 15000000, category: 'Income' });
  });

  it.each([
    ['fenced', `\`\`\`json\n${JSON.stringify(answer())}\n\`\`\``],
    ['surrounded by text', `Here it is {as asked}: ${JSON.stringify(answer())} Done.`],
    ['with braces in strings', JSON.stringify(answer({ memo: 'a } b { c \\" }' }))],
    ['followed by a second object', `${JSON.stringify(answer())} {"is_transaction": false}`],
    ['after a think block', `<think>{"is_transaction": false}</think>${JSON.stringify(answer())}`],
  ])('extracts JSON that is %s', async (_name, content) => {
    const { env } = setup(chat(content));
    const result = await parseMessage(env, message());
    expect(result).toMatchObject({ kind: 'transaction', tx: { amount: 250000 } });
  });

  it.each([{ response: JSON.stringify(answer()) }, { response: answer() }])('reads the response field', async (out) => {
    const { env } = setup(out);
    expect((await parseMessage(env, message())).kind).toBe('transaction');
  });

  it('retries once with the validation error', async () => {
    const { AI, env } = setup(chat(JSON.stringify(answer({ direction: 'sideways' }))), chat(JSON.stringify(answer())));
    expect((await parseMessage(env, message())).kind).toBe('transaction');
    expect(AI.run).toHaveBeenCalledTimes(2);
    expect(AI.run.mock.calls[1][1].messages[1].content).toContain('rejected: direction:');
  });

  it.each([
    ['no JSON', 'SECRET-OUTPUT sorry'],
    ['a zero amount', JSON.stringify(answer({ amount: 0, memo: 'SECRET-OUTPUT' }))],
    ['a vague amount', JSON.stringify(answer({ amount: '250k', memo: 'SECRET-OUTPUT' }))],
    ['no is_transaction', '{"memo": "SECRET-OUTPUT"}'],
    ['empty content', null],
  ])('returns a short error after two answers with %s', async (_name, content) => {
    const { AI, env } = setup(chat(content));
    const result = await parseMessage(env, message());
    expect(AI.run).toHaveBeenCalledTimes(2);
    expect(errorOf(result)).toMatch(/^invalid model output: /);
    expect(errorOf(result).length).toBeLessThanOrEqual(300);
    expect(errorOf(result)).not.toContain('SECRET-OUTPUT');
  });

  it('does not copy the request into the error of a failed call', async () => {
    const AI = fakeAi(async () => {
      throw new Error(`3040: Capacity exceeded for input "${message().body}"`);
    });
    const result = await parseMessage(makeEnv({ AI }), message());
    expect(result).toEqual({ kind: 'error', error: 'AI call failed: Error: 3040: Capacity exceeded for input', model: MODEL });
    expect(AI.run).toHaveBeenCalledOnce();
  });
});

describe('normalisation', () => {
  it.each([
    [-250000, 250000],
    [250000.0, 250000],
    ['250,000', 250000],
    ['-250.000', 250000],
    ['250.000đ', 250000],
    ['250,000 VND', 250000],
    ['250,000.00', 250000],
    ['1.250.000', 1250000],
  ])('turns amount %s into %s', async (amount, expected) => {
    expect((await parsed({ amount })).amount).toBe(expected);
  });

  it('does not read an unquoted 250.000 as 250', async () => {
    const { env } = setup(chat('{"is_transaction": true, "direction": "out", "amount": -250.000, "balance": 4.120.000}'));
    expect(await parseMessage(env, message())).toMatchObject({ tx: { amount: 250000, balance: 4120000 } });
  });

  it('keeps the sign of the balance and drops an unreadable one', async () => {
    expect((await parsed({ balance: '-1,000' })).balance).toBe(-1000);
    expect((await parsed({ balance: 'unknown' })).balance).toBeNull();
  });

  it('maps unknown categories to Other', async () => {
    expect((await parsed({ category: 'Pets' })).category).toBe('Other');
    expect((await parsed({ category: null })).category).toBe('Other');
  });

  it.each([
    [null, RECEIVED],
    ['yesterday', RECEIVED],
    ['2026-12-26T12:31:00', RECEIVED],
    ['2026-11-01T12:31:00', RECEIVED],
    ['2026-12-25T10:00:00', '2026-12-25T03:00:00.000Z'],
    ['2026-12-01T12:31', '2026-12-01T05:31:00.000Z'],
  ])('resolves the time %s', async (occurred_at, expected) => {
    expect((await parsed({ occurred_at })).occurred_at).toBe(expected);
  });

  it('defaults and clamps the confidence', async () => {
    expect((await parsed({ confidence: undefined })).confidence).toBe(0.5);
    expect((await parsed({ confidence: 7 })).confidence).toBe(1);
    expect((await parsed({ confidence: -1 })).confidence).toBe(0);
    expect((await parsed({ confidence: '0.4' })).confidence).toBe(0.4);
  });

  it('turns empty strings into null and limits the bank code', async () => {
    const tx = await parsed({ account_tail: 123, counterparty: '  ', memo: '', bank: 'a'.repeat(30) });
    expect(tx).toMatchObject({ account_tail: '123', counterparty: null, memo: null, bank: 'A'.repeat(20) });
    expect((await parsed({ bank: '' })).bank).toBe('UNKNOWN');
  });
});
