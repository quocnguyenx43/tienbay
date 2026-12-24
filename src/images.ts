import { getConfig, type Env } from './env';
import { hmacHex, timingSafeEqual } from './lib/crypto';
import { json } from './lib/http';

// No SVG: it can carry script, and these bytes are served from the app origin.
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic'];

export async function putImage(env: Env, messageId: string, bytes: ArrayBuffer, contentType: string): Promise<string> {
  const key = `img/${messageId}`;
  await env.IMAGES.put(key, bytes, {
    expirationTtl: getConfig(env).imageRetentionDays * 86_400,
    metadata: { contentType },
  });
  return key;
}

export async function getImage(env: Env, key: string): Promise<{ bytes: ArrayBuffer; contentType: string } | null> {
  const { value, metadata } = await env.IMAGES.getWithMetadata<{ contentType: string }>(key, 'arrayBuffer');
  if (value === null) return null;
  const stored = metadata?.contentType ?? '';
  return { bytes: value, contentType: IMAGE_TYPES.includes(stored) ? stored : 'image/jpeg' };
}

export async function imageUrl(env: Env, appUrl: string, messageId: string): Promise<string> {
  return `${appUrl}/img/${messageId}?sig=${await signature(env, messageId)}`;
}

export async function handleImageGet(request: Request, env: Env, messageId: string): Promise<Response> {
  const sig = new URL(request.url).searchParams.get('sig');
  if (!sig || !env.INGEST_KEY || !timingSafeEqual(sig, await signature(env, messageId))) {
    return json({ ok: false, error: 'forbidden' }, 403);
  }
  const image = await getImage(env, `img/${messageId}`);
  if (!image) return json({ ok: false, error: 'not_found' }, 404);
  return new Response(image.bytes, {
    headers: {
      'Content-Type': image.contentType,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function signature(env: Env, messageId: string): Promise<string> {
  return hmacHex(env.INGEST_KEY, `img:${messageId}`);
}
