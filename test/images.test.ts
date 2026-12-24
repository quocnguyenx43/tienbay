import { afterEach, describe, expect, it, vi } from 'vitest';
import { getImage, handleImageGet, imageUrl, putImage } from '../src/images';
import { makeEnv } from './helpers';

const env = makeEnv();
const bytes = new Uint8Array([1, 2, 3]).buffer;
const get = (url: string, id: string, target = env) => handleImageGet(new Request(url), target, id);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('store', () => {
  it('sets the key, the retention and the content type', async () => {
    const put = vi.spyOn(env.IMAGES, 'put');
    expect(await putImage(makeEnv({ IMAGE_RETENTION_DAYS: '2' }), 'msg_store', bytes, 'image/webp')).toBe(
      'img/msg_store',
    );
    expect(put.mock.calls[0][2]).toEqual({ expirationTtl: 172_800, metadata: { contentType: 'image/webp' } });
    expect((await getImage(env, 'img/msg_store'))?.contentType).toBe('image/webp');
    expect(await getImage(env, 'img/msg_none')).toBeNull();
  });
});

describe('GET /img/:id', () => {
  it('serves the image through the signed link', async () => {
    await putImage(env, 'msg_get', bytes, 'image/png');
    const url = await imageUrl(env, 'https://app.test', 'msg_get');
    expect(url).toMatch(/^https:\/\/app\.test\/img\/msg_get\?sig=[0-9a-f]{64}$/);
    expect(url).not.toContain('test-ingest');
    const response = await get(url, 'msg_get');
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/png');
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=3600');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(await response.arrayBuffer()).toEqual(bytes);
  });

  it('never serves a non-image type', async () => {
    await env.IMAGES.put('img/msg_html', '<script>', { metadata: { contentType: 'text/html' } });
    const response = await get(await imageUrl(env, 'https://app.test', 'msg_html'), 'msg_html');
    expect(response.headers.get('Content-Type')).toBe('image/jpeg');
  });

  it('returns 403 for a bad signature without reading KV', async () => {
    await putImage(env, 'msg_sig', bytes, 'image/png');
    const read = vi.spyOn(env.IMAGES, 'getWithMetadata');
    const other = new URL(await imageUrl(env, 'https://app.test', 'msg_other')).search;
    for (const query of ['', '?sig=', '?sig=abc', other]) {
      expect((await get(`https://app.test/img/msg_sig${query}`, 'msg_sig')).status, query).toBe(403);
    }
    const url = await imageUrl(env, 'https://app.test', 'msg_sig');
    expect((await get(url, 'msg_sig', makeEnv({ INGEST_KEY: 'rotated' }))).status).toBe(403);
    expect((await get(url, 'msg_sig', makeEnv({ INGEST_KEY: '' }))).status).toBe(403);
    expect(read).not.toHaveBeenCalled();
  });

  it('returns 404 when the image is missing or expired', async () => {
    await putImage(env, 'msg_gone', bytes, 'image/png');
    // KV removes an expired key, so a delete gives the same state.
    await env.IMAGES.delete('img/msg_gone');
    const response = await get(await imageUrl(env, 'https://app.test', 'msg_gone'), 'msg_gone');
    expect(response.status).toBe(404);
  });
});
