import { createExecutionContext } from 'cloudflare:test';
import { renderSVG } from 'uqr';
import { describe, expect, it } from 'vitest';
import worker from '../src/index';
import { makeEnv } from './helpers';

const env = makeEnv();
const call = (path: string, method = 'GET') =>
  worker.fetch(new Request(`https://app.test${path}`, { method }), env, createExecutionContext());

describe('setup page', () => {
  it('shows the app URL and never a key', async () => {
    const response = await call('/setup');
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8');
    expect(html).toContain('<code id="url">https://app.test</code>');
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

  it('has one QR code, for this page, and a button for each shortcut', async () => {
    const html = await (await call('/setup')).text();
    const links = [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(links).size).toBe(2);
    for (const link of links) {
      expect(link).toMatch(/^https:\/\/www\.icloud\.com\/shortcuts\/[0-9a-f]{32}$/);
    }
    expect(html.match(/<svg/g)).toHaveLength(1);
    expect(html).toContain(renderSVG('https://app.test/setup', { border: 3 }));
  });

  it.each([
    ['GET', '/setup/'],
    ['POST', '/setup'],
  ])('answers 404 to %s %s', async (method, path) => {
    expect((await call(path, method)).status).toBe(404);
  });
});
