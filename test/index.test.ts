import { createExecutionContext } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleScheduled } from '../src/cron';
import { handleImageGet } from '../src/images';
import { handleIngest } from '../src/ingest';
import { handleMcp } from '../src/mcp';
import { handleHealth, handleStatus } from '../src/status';
import { makeEnv } from './helpers';

vi.mock('../src/cron', () => ({ handleScheduled: vi.fn() }));
vi.mock('../src/images', () => ({ handleImageGet: vi.fn(async () => new Response('image')) }));
vi.mock('../src/ingest', () => ({ handleIngest: vi.fn(async () => new Response('ingest')) }));
vi.mock('../src/mcp', () => ({ handleMcp: vi.fn(async () => new Response('mcp')) }));
vi.mock('../src/status', () => ({
  handleHealth: vi.fn(async () => new Response('health')),
  handleStatus: vi.fn(async () => new Response('status')),
}));

// The pool preloads `main` with the real handlers, so load the router again to give it the mocks.
vi.resetModules();
const { default: worker } = await import('../src/index');
const env = makeEnv();
const call = (path: string, method = 'GET') =>
  worker.fetch(new Request(`https://app.test${path}`, { method }), env, createExecutionContext());

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('router', () => {
  it('answers the root', async () => {
    const response = await call('/');
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('tienbay');
  });

  it.each([
    ['GET', '/health', 'health', handleHealth],
    ['GET', '/status', 'status', handleStatus],
    ['POST', '/ingest', 'ingest', handleIngest],
    ['GET', '/img/msg_1?sig=a', 'image', handleImageGet],
    ['POST', '/mcp', 'mcp', handleMcp],
    ['DELETE', '/mcp', 'mcp', handleMcp],
  ])('routes %s %s', async (method, path, body, handler) => {
    expect(await (await call(path, method)).text()).toBe(body);
    expect(handler).toHaveBeenCalledOnce();
  });

  it('passes the message id to the image handler', async () => {
    await call('/img/msg_abc');
    expect(vi.mocked(handleImageGet).mock.calls[0][2]).toBe('msg_abc');
  });

  it.each([
    ['GET', '/nope'],
    ['GET', '/ingest'],
    ['POST', '/health'],
    ['GET', '/img/'],
    ['GET', '/img/a/b'],
  ])('returns 404 for %s %s', async (method, path) => {
    const response = await call(path, method);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ ok: false, error: 'not_found' });
  });

  it('turns an uncaught error into 500 and logs only the message', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(handleHealth).mockRejectedValueOnce(new Error('boom'));
    const response = await call('/health');
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ ok: false, error: 'internal' });
    expect(log).toHaveBeenCalledWith('boom');
  });

  it('runs the cron with the scheduled time', async () => {
    await worker.scheduled({ scheduledTime: 123, cron: '0 * * * *', noRetry() {} }, env);
    expect(vi.mocked(handleScheduled).mock.calls[0][1]).toBe(123);
  });
});
