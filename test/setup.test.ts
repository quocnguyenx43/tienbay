import { createExecutionContext } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import worker from '../src/index';
import { makeEnv } from './helpers';

const env = makeEnv();
const call = (path: string, method = 'GET') =>
  worker.fetch(new Request(`https://app.test${path}`, { method }), env, createExecutionContext());

describe('setup page', () => {
  it('shows the app URL and a QR code, and never a key', async () => {
    const response = await call('/setup');
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(html).toContain('<code id="url">https://app.test</code>');
    expect(html).toContain('<svg');
    expect(html).not.toContain(env.INGEST_KEY);
    expect(html).not.toContain(env.MCP_KEY);
  });

  it('moves plain http to https, except on localhost', async () => {
    const open = (url: string) => worker.fetch(new Request(url, { redirect: 'manual' }), env, createExecutionContext());
    const response = await open('http://app.test/setup');
    expect(response.status).toBe(301);
    expect(response.headers.get('Location')).toBe('https://app.test/setup');
    expect((await open('http://localhost:8787/setup')).status).toBe(200);
  });

  it('links only to shortcuts that exist', async () => {
    const html = await (await call('/setup')).text();
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
    expect(links).toHaveLength(2);
    for (const link of links) {
      const response = await call(link);
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Disposition')).toMatch(/^attachment; filename="tienbay-\w+\.shortcut"$/);
      // "AEA1" starts every signed shortcut.
      expect(new TextDecoder().decode((await response.arrayBuffer()).slice(0, 4))).toBe('AEA1');
    }
  });

  it.each([
    ['GET', '/setup/nope.shortcut'],
    ['GET', '/setup/'],
    ['POST', '/setup'],
  ])('answers 404 to %s %s', async (method, path) => {
    expect((await call(path, method)).status).toBe(404);
  });
});
