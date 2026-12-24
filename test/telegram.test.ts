import { afterEach, describe, expect, it, vi } from 'vitest';
import { escapeHtml, sendTelegram, telegramOn } from '../src/telegram';
import { makeEnv } from './helpers';

const TOKEN = '123:secret-token';
const env = makeEnv({ TELEGRAM_BOT_TOKEN: TOKEN, TELEGRAM_CHAT_ID: '42' });

const answer = (body: unknown, status = 200) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(body, { status }));

const sentText = (fetchSpy: ReturnType<typeof answer>): string =>
  JSON.parse(fetchSpy.mock.calls[0][1]?.body as string).text;

afterEach(() => vi.restoreAllMocks());

describe('telegramOn', () => {
  it('needs both the token and the chat id', () => {
    expect(telegramOn(env)).toBe(true);
    expect(telegramOn(makeEnv({ TELEGRAM_BOT_TOKEN: TOKEN }))).toBe(false);
    expect(telegramOn(makeEnv({ TELEGRAM_CHAT_ID: '42' }))).toBe(false);
    expect(telegramOn(makeEnv({ TELEGRAM_BOT_TOKEN: '', TELEGRAM_CHAT_ID: '42' }))).toBe(false);
  });
});

describe('escapeHtml', () => {
  it('escapes &, < and >', () => {
    expect(escapeHtml('<b>a & b</b> &lt;')).toBe('&lt;b&gt;a &amp; b&lt;/b&gt; &amp;lt;');
  });
});

describe('sendTelegram', () => {
  it('posts an HTML message', async () => {
    const fetchSpy = answer({ ok: true, result: {} });
    expect(await sendTelegram(env, '<b>hi</b>')).toBe(true);
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe(`https://api.telegram.org/bot${TOKEN}/sendMessage`);
    expect(init?.method).toBe('POST');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(init?.body as string)).toEqual({ chat_id: '42', text: '<b>hi</b>', parse_mode: 'HTML' });
  });

  it('does nothing when off', async () => {
    const fetchSpy = answer({ ok: true });
    expect(await sendTelegram(makeEnv(), 'hi')).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns false when Telegram answers not ok', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    answer({ ok: false, error_code: 400, description: 'Bad Request: chat not found' }, 400);
    expect(await sendTelegram(env, 'hi')).toBe(false);
    expect(log.mock.calls.join()).not.toContain(TOKEN);
  });

  it('returns false and keeps the token out of the log when fetch throws', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error(`cannot reach https://api.telegram.org/bot${TOKEN}`));
    expect(await sendTelegram(env, 'hi')).toBe(false);
    expect(log).toHaveBeenCalled();
    expect(log.mock.calls.join()).not.toContain(TOKEN);
  });

  it('returns false on an answer that is not JSON', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('<html>', { status: 502 }));
    expect(await sendTelegram(env, 'hi')).toBe(false);
  });

  it('cuts a long message to 4096 characters', async () => {
    const fetchSpy = answer({ ok: true });
    await sendTelegram(env, 'x'.repeat(5000));
    expect(sentText(fetchSpy)).toHaveLength(4096);
  });

  it('cuts at a line end, so no tag or entity is broken', async () => {
    const fetchSpy = answer({ ok: true });
    await sendTelegram(env, `${'x'.repeat(4090)}\n<b>long tail</b>`);
    expect(sentText(fetchSpy)).toBe('x'.repeat(4090));
  });

  it('drops a broken entity in a single long line', async () => {
    const fetchSpy = answer({ ok: true });
    await sendTelegram(env, `${'x'.repeat(4093)}&amp;`);
    expect(sentText(fetchSpy)).toBe('x'.repeat(4093));
  });
});
