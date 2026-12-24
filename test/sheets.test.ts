import { afterEach, describe, expect, it, vi } from 'vitest';
import { pushToSheets } from '../src/sync/sheets';
import type { SyncPayload } from '../src/types';
import { makeEnv } from './helpers';

const HOOK = 'https://script.google.com/macros/s/abc/exec';
const ECHO = 'https://script.googleusercontent.com/macros/echo?user_content_key=k';
const env = makeEnv({ SHEETS_WEBHOOK_URL: HOOK, SHEETS_SECRET: 'sheet-secret' });
const payload: SyncPayload = {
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
};

const redirect = (location: string) => new Response(null, { status: 302, headers: { Location: location } });
const replies = (...responses: Response[]) => {
  const spy = vi.spyOn(globalThis, 'fetch');
  for (const response of responses) spy.mockResolvedValueOnce(response);
  return spy;
};

afterEach(() => vi.restoreAllMocks());

describe('pushToSheets', () => {
  it('posts the secret in the body and follows one redirect with GET', async () => {
    const spy = replies(redirect(ECHO), Response.json({ ok: true }));
    expect(await pushToSheets(env, payload)).toEqual({ ok: true });
    expect(spy).toHaveBeenCalledTimes(2);

    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(HOOK);
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('manual');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({ secret: 'sheet-secret', ...payload });

    const [target, second] = spy.mock.calls[1] as [string, RequestInit];
    expect(target).toBe(ECHO);
    expect(second.method).toBe('GET');
    expect(second.redirect).toBe('manual');
    expect(second.body).toBeUndefined();
  });

  it('accepts a duplicate answer', async () => {
    replies(Response.json({ ok: true, duplicate: true }));
    expect(await pushToSheets(env, payload)).toEqual({ ok: true });
  });

  it.each([
    'https://evil.example/x',
    'https://evilgoogle.com/x',
    'https://google.com.evil.example/x',
    'http://script.googleusercontent.com/x',
  ])('does not follow a redirect to %s', async (location) => {
    const spy = replies(redirect(location));
    expect(await pushToSheets(env, payload)).toEqual({
      ok: false,
      error: 'Sheets: HTTP 302 redirect to an unexpected address',
    });
    expect(spy).toHaveBeenCalledOnce();
  });

  it('explains an HTML answer', async () => {
    replies(redirect('https://accounts.google.com/login'), new Response('<html>Sign in</html>'));
    expect(await pushToSheets(env, payload)).toEqual({
      ok: false,
      error: 'Sheets: reply is not JSON: is the web app access set to Anyone? (HTTP 200)',
    });
  });

  it('reports the script error without the secret', async () => {
    replies(Response.json({ ok: false, error: 'wrong sheet-secret' }));
    expect(await pushToSheets(env, payload)).toEqual({ ok: false, error: 'Sheets: wrong ***' });
  });

  it('reports network errors and timeouts without the URL', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error(`cannot load ${HOOK}`));
    expect(await pushToSheets(env, payload)).toEqual({ ok: false, error: 'Sheets: network error' });
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new DOMException('slow', 'TimeoutError'));
    expect(await pushToSheets(env, payload)).toEqual({ ok: false, error: 'Sheets: timeout' });
  });
});
