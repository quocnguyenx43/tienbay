import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSetting, setSetting } from '../src/db';
import { pushToNotion } from '../src/sync/notion';
import type { SyncPayload } from '../src/types';
import { makeEnv, resetDb } from './helpers';

const env = makeEnv({ NOTION_TOKEN: 'ntn_token', NOTION_PAGE_ID: 'page-1' });
const API = 'https://api.notion.com/v1';
const payload: SyncPayload = {
  id: 'tx_1',
  time: '2026-12-24T12:31:00+07:00',
  bank: 'TCB',
  direction: 'out',
  amount: 250000,
  balance: null,
  counterparty: null,
  memo: 'an trua',
  category: 'Food, drink',
  image: null,
};

const replies = (...responses: Response[]) => {
  const spy = vi.spyOn(globalThis, 'fetch');
  for (const response of responses) spy.mockResolvedValueOnce(response);
  return spy;
};
const sent = (spy: ReturnType<typeof replies>, index: number) => {
  const [url, init] = spy.mock.calls[index] as [string, RequestInit];
  return {
    url,
    method: init.method,
    headers: init.headers,
    signal: init.signal,
    body: init.body === undefined ? undefined : JSON.parse(init.body as string),
  };
};
const database = () => Response.json({ object: 'database', id: 'db-1', data_sources: [{ id: 'ds-1', name: 'tienbay' }] });
const page = (id = 'page-9') => Response.json({ object: 'page', id });
const apiError = (status: number, code = 'error', message = 'bad') =>
  Response.json({ object: 'error', status, code, message }, { status });

beforeEach(resetDb);
afterEach(() => vi.restoreAllMocks());

describe('pushToNotion', () => {
  it('creates the database once, then adds pages', async () => {
    const spy = replies(database(), page(), page('page-10'));
    expect(await pushToNotion(env, payload, 0)).toEqual({ ok: true, remoteId: 'page-9' });
    expect(await pushToNotion(env, { ...payload, id: 'tx_2' }, 0)).toEqual({ ok: true, remoteId: 'page-10' });
    expect(spy).toHaveBeenCalledTimes(3);
    expect(await getSetting(env.DB, 'notion_data_source_id')).toBe('ds-1');

    const create = sent(spy, 0);
    expect(create.url).toBe(`${API}/databases`);
    expect(create.method).toBe('POST');
    expect(create.headers).toEqual({
      Authorization: 'Bearer ntn_token',
      'Notion-Version': '2026-12-01',
      'Content-Type': 'application/json',
    });
    expect(create.signal).toBeInstanceOf(AbortSignal);
    expect(create.body.parent).toEqual({ type: 'page_id', page_id: 'page-1' });
    expect(create.body.title[0].text.content).toBe('tienbay');
    expect(Object.keys(create.body.initial_data_source.properties)).toEqual([
      'Memo', 'ID', 'Time', 'Bank', 'Direction', 'Amount', 'Balance', 'Counterparty', 'Category', 'Image',
    ]);

    const add = sent(spy, 1);
    expect(add.url).toBe(`${API}/pages`);
    expect(add.body.parent).toEqual({ type: 'data_source_id', data_source_id: 'ds-1' });
    expect(add.body.properties).toEqual({
      Memo: { title: [{ type: 'text', text: { content: 'an trua' } }] },
      ID: { rich_text: [{ type: 'text', text: { content: 'tx_1' } }] },
      Time: { date: { start: '2026-12-24T12:31:00+07:00' } },
      Bank: { select: { name: 'TCB' } },
      Direction: { select: { name: 'out' } },
      Amount: { number: 250000 },
      Balance: { number: null },
      Counterparty: { rich_text: [] },
      Category: { select: { name: 'Food  drink' } },
      Image: { url: null },
    });
  });

  it('reads the data source ID with GET when the create reply has none', async () => {
    const spy = replies(Response.json({ object: 'database', id: 'db-1' }), database(), page());
    expect(await pushToNotion(env, payload, 0)).toMatchObject({ ok: true });
    expect(sent(spy, 1)).toMatchObject({ url: `${API}/databases/db-1`, method: 'GET', body: undefined });
  });

  it('cuts long text and builds a title without a memo', async () => {
    await setSetting(env.DB, 'notion_data_source_id', 'ds-1');
    const spy = replies(page(), page());
    await pushToNotion(env, { ...payload, memo: 'a'.repeat(2500) }, 0);
    await pushToNotion(env, { ...payload, memo: null }, 0);
    expect(sent(spy, 0).body.properties.Memo.title[0].text.content).toHaveLength(2000);
    expect(sent(spy, 1).body.properties.Memo.title[0].text.content).toBe('TCB out');
  });

  it('queries by ID on a retry and stops at a hit', async () => {
    await setSetting(env.DB, 'notion_data_source_id', 'ds-1');
    const spy = replies(Response.json({ results: [{ object: 'page', id: 'page-old' }] }));
    expect(await pushToNotion(env, payload, 1)).toEqual({ ok: true, remoteId: 'page-old' });
    expect(spy).toHaveBeenCalledOnce();
    expect(sent(spy, 0)).toMatchObject({
      url: `${API}/data_sources/ds-1/query`,
      method: 'POST',
      body: { filter: { property: 'ID', rich_text: { equals: 'tx_1' } }, page_size: 1 },
    });
  });

  it('adds the page on a retry without a hit', async () => {
    await setSetting(env.DB, 'notion_data_source_id', 'ds-1');
    const spy = replies(Response.json({ results: [] }), page());
    expect(await pushToNotion(env, payload, 2)).toEqual({ ok: true, remoteId: 'page-9' });
    expect(sent(spy, 1).url).toBe(`${API}/pages`);
  });

  it('forgets the data source on 404', async () => {
    await setSetting(env.DB, 'notion_data_source_id', 'ds-gone');
    replies(apiError(404, 'object_not_found'));
    expect(await pushToNotion(env, payload, 0)).toEqual({
      ok: false,
      error: 'Notion 404: check NOTION_PAGE_ID and that the connection is added to the page',
    });
    expect(await getSetting(env.DB, 'notion_data_source_id')).toBeNull();
  });

  it('gives short errors without the token', async () => {
    replies(apiError(401, 'unauthorized'));
    expect(await pushToNotion(env, payload, 0)).toEqual({
      ok: false,
      error: 'Notion 401: check NOTION_TOKEN and that the connection is added to the page',
    });
    await setSetting(env.DB, 'notion_data_source_id', 'ds-1');
    replies(apiError(429, 'rate_limited'));
    expect(await pushToNotion(env, payload, 0)).toEqual({ ok: false, error: 'Notion 429: rate limited' });
    replies(apiError(400, 'validation_error', `ntn_token ${'x'.repeat(500)}`));
    const result = await pushToNotion(env, payload, 0);
    expect(result.ok === false && result.error).toMatch(/^Notion 400: validation_error \*\*\* x+$/);
    expect(result.ok === false && result.error).toHaveLength(300);
    expect(await getSetting(env.DB, 'notion_data_source_id')).toBe('ds-1');
  });

  it('reports network errors and timeouts', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('boom ntn_token'));
    expect(await pushToNotion(env, payload, 0)).toEqual({ ok: false, error: 'Notion: network error' });
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new DOMException('slow', 'TimeoutError'));
    expect(await pushToNotion(env, payload, 0)).toEqual({ ok: false, error: 'Notion: timeout' });
  });
});
