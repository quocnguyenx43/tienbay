import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMessage, getSetting } from '../src/db';
import { makeEnv, resetDb } from './helpers';

vi.mock('../src/pipeline', () => ({ processMessage: vi.fn(async () => {}) }));

// The pool preloads `main` with the real modules, so load them again to get the mock.
vi.resetModules();
const { handleIngest } = await import('../src/ingest');
const { processMessage } = await import('../src/pipeline');

const env = makeEnv();
const MB4 = 4 * 1024 * 1024;

async function ingest(init: RequestInit, key: string | null = 'test-ingest', target = env) {
  const headers = new Headers(init.headers);
  if (key !== null) headers.set('Authorization', `Bearer ${key}`);
  const waiting: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => waiting.push(p), passThroughOnException() {} };
  const response = await handleIngest(
    new Request('https://app.test/ingest', { ...init, method: 'POST', headers }),
    target,
    ctx as unknown as ExecutionContext,
  );
  await Promise.all(waiting);
  return { status: response.status, data: (await response.json()) as { id: string; status?: string; error?: string } };
}

const jsonBody = (body: unknown): RequestInit => ({
  headers: { 'Content-Type': 'application/json' },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});

function imageBody(bytes: Uint8Array, type = 'image/jpeg', text?: string): RequestInit {
  const form = new FormData();
  form.set('image', new File([bytes], 'shot', { type }));
  if (text !== undefined) form.set('text', text);
  return { body: form };
}

const count = async () => env.DB.prepare('SELECT COUNT(*) AS n FROM messages').first<number>('n');

beforeEach(resetDb);
afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('auth', () => {
  it.each([
    ['no header', null, env],
    ['a wrong key', 'nope', env],
    ['the MCP key', 'test-mcp', env],
    ['an unset key', 'undefined', makeEnv({ INGEST_KEY: '' })],
  ])('rejects %s before it reads the body', async (_, key, target) => {
    const { status, data } = await ingest(jsonBody('{broken'), key, target);
    expect(status).toBe(401);
    expect(data).toEqual({ ok: false, error: 'unauthorized' });
    expect(await count()).toBe(0);
  });
});

describe('text', () => {
  it('stores the message and starts the pipeline', async () => {
    const { status, data } = await ingest(jsonBody({ app: 'TCB', title: 'Balance', body: ' -250,000VND ' }));
    expect(status).toBe(202);
    expect(data).toEqual({ ok: true, id: expect.stringMatching(/^msg_/), status: 'pending' });
    expect(await getMessage(env.DB, data.id)).toMatchObject({
      kind: 'text',
      app: 'TCB',
      title: 'Balance',
      body: '-250,000VND',
      image_key: null,
      status: 'pending',
      attempts: 0,
    });
    expect(await getSetting(env.DB, 'app_url')).toBe('https://app.test');
    expect(vi.mocked(processMessage).mock.calls.map((call) => call[1])).toEqual([data.id]);
  });

  it('cuts long fields', async () => {
    const { data } = await ingest(
      jsonBody({ app: 'a'.repeat(300), title: 't'.repeat(600), body: `${'b'.repeat(3999)}😀tail` }),
    );
    const row = await getMessage(env.DB, data.id);
    expect(row?.app).toHaveLength(200);
    expect(row?.title).toHaveLength(500);
    expect(row?.body).toBe(`${'b'.repeat(3999)}\uFFFD`);
  });

  it('marks a repeat as duplicate', async () => {
    await ingest(jsonBody({ app: 'TCB', body: 'Pay 1  VND' }));
    vi.mocked(processMessage).mockClear();
    const { status, data } = await ingest(jsonBody({ app: 'tcb', body: 'pay 1\nvnd' }));
    expect(status).toBe(202);
    expect(data.status).toBe('duplicate');
    expect((await getMessage(env.DB, data.id))?.status).toBe('duplicate');
    expect(processMessage).not.toHaveBeenCalled();
  });

  it('accepts a repeat after the window', async () => {
    const first = await ingest(jsonBody({ body: 'same' }));
    const old = new Date(Date.now() - 11 * 60_000).toISOString();
    await env.DB.prepare('UPDATE messages SET received_at = ? WHERE id = ?').bind(old, first.data.id).run();
    expect((await ingest(jsonBody({ body: 'same' }))).data.status).toBe('pending');
  });

  it.each([
    ['broken JSON', '{broken'],
    ['an array', '[{"body":"x"}]'],
    ['a string', '"x"'],
    ['null', 'null'],
    ['a number as body', '{"body":1}'],
    ['no title and no body', '{"app":"TCB","title":"  "}'],
  ])('returns 400 for %s', async (_, body) => {
    expect((await ingest(jsonBody(body))).status).toBe(400);
    expect(await count()).toBe(0);
  });

  it('returns 413 for a huge JSON body', async () => {
    expect((await ingest(jsonBody({ body: 'x'.repeat(300_000) }))).status).toBe(413);
    expect(await count()).toBe(0);
  });

  it('returns 415 for another content type', async () => {
    expect((await ingest({ headers: { 'Content-Type': 'text/plain' }, body: 'x' })).status).toBe(415);
    expect(await count()).toBe(0);
  });
});

describe('image', () => {
  it('stores the image and the message', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const { status, data } = await ingest(imageBody(bytes, 'image/png', 'lunch'));
    expect(status).toBe(202);
    expect(await getMessage(env.DB, data.id)).toMatchObject({
      kind: 'image',
      body: 'lunch',
      image_key: `img/${data.id}`,
      status: 'pending',
    });
    const stored = await env.IMAGES.getWithMetadata(`img/${data.id}`, 'arrayBuffer');
    expect(new Uint8Array(stored.value!)).toEqual(bytes);
    expect(stored.metadata).toEqual({ contentType: 'image/png' });
    expect(processMessage).toHaveBeenCalledOnce();
  });

  it('does not store a duplicate image again', async () => {
    await ingest(imageBody(new Uint8Array([4, 5])));
    vi.mocked(processMessage).mockClear();
    const put = vi.spyOn(env.IMAGES, 'put');
    const { data } = await ingest(imageBody(new Uint8Array([4, 5])));
    expect(data.status).toBe('duplicate');
    expect((await getMessage(env.DB, data.id))?.image_key).toBeNull();
    expect(put).not.toHaveBeenCalled();
    expect(processMessage).not.toHaveBeenCalled();
  });

  it('accepts an image of the maximum size', async () => {
    expect((await ingest(imageBody(new Uint8Array(MB4)))).status).toBe(202);
  });

  it.each([MB4 + 1, MB4 + 100_000])('returns 413 for %i bytes and stores nothing', async (size) => {
    const put = vi.spyOn(env.IMAGES, 'put');
    expect((await ingest(imageBody(new Uint8Array(size)))).status).toBe(413);
    expect(put).not.toHaveBeenCalled();
    expect(await count()).toBe(0);
  });

  it.each(['image/svg+xml', 'text/html', 'image/gif'])('returns 415 for %s', async (type) => {
    const put = vi.spyOn(env.IMAGES, 'put');
    expect((await ingest(imageBody(new Uint8Array([1]), type))).status).toBe(415);
    expect(put).not.toHaveBeenCalled();
  });

  it('returns 400 without an image file', async () => {
    const form = new FormData();
    form.set('image', 'not a file');
    expect((await ingest({ body: form })).status).toBe(400);
    expect((await ingest(imageBody(new Uint8Array()))).status).toBe(400);
    const broken = { headers: { 'Content-Type': 'multipart/form-data; boundary=x' }, body: 'junk' };
    expect((await ingest(broken)).status).toBe(400);
    expect(await count()).toBe(0);
  });
});
