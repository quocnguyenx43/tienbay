import { z } from 'zod';
import { findRecentMessageByHash, insertMessage, setSetting } from './db';
import type { Env } from './env';
import { IMAGE_TYPES, putImage } from './images';
import { newId, sha256Hex } from './lib/crypto';
import { bearerOk, json } from './lib/http';
import { nowIso } from './lib/time';
import { processMessage } from './pipeline';
import type { MessageRow } from './types';

const DUPLICATE_WINDOW_MIN = 10;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_JSON_BYTES = 256 * 1024;
// Room for the multipart boundaries, part headers and the `text` field around the image.
const MAX_MULTIPART_BYTES = MAX_IMAGE_BYTES + 64 * 1024;
const MAX_APP_CHARS = 200;
const MAX_TITLE_CHARS = 500;
const MAX_BODY_CHARS = 4000;

const textSchema = z.object({
  app: z.string().nullish(),
  title: z.string().nullish(),
  body: z.string().nullish(),
});

type Input = Pick<MessageRow, 'kind' | 'app' | 'title' | 'body' | 'content_hash'> & {
  image?: { bytes: ArrayBuffer; type: string };
};

export async function handleIngest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!bearerOk(request, env.INGEST_KEY)) return fail(401, 'unauthorized');

  const input = await readInput(request);
  if (input instanceof Response) return input;
  const { image, ...fields } = input;

  const id = newId('msg');
  const since = new Date(Date.now() - DUPLICATE_WINDOW_MIN * 60_000).toISOString();
  const duplicate = (await findRecentMessageByHash(env.DB, fields.content_hash, since)) !== null;
  const status = duplicate ? 'duplicate' : 'pending';
  const imageKey = image && !duplicate ? await putImage(env, id, image.bytes, image.type) : null;

  await insertMessage(env.DB, {
    ...fields,
    id,
    received_at: nowIso(),
    image_key: imageKey,
    status,
    attempts: 0,
    error: null,
    model: null,
    transaction_id: null,
  });

  if (!duplicate) {
    // Stored before the pipeline starts, because the sync step builds image links from it.
    await setSetting(env.DB, 'app_url', new URL(request.url).origin);
    ctx.waitUntil(processMessage(env, id));
  }
  return json({ ok: true, id, status }, 202);
}

async function readInput(request: Request): Promise<Input | Response> {
  const header = request.headers.get('Content-Type') ?? '';
  const type = header.split(';')[0].trim().toLowerCase();
  if (type !== 'application/json' && type !== 'multipart/form-data') return fail(415, 'unsupported_type');

  const bytes = await readCapped(request, type === 'application/json' ? MAX_JSON_BYTES : MAX_MULTIPART_BYTES);
  if (!bytes) return fail(413, 'too_large');

  return type === 'application/json' ? readText(bytes) : readImage(bytes, header);
}

async function readText(bytes: ArrayBuffer): Promise<Input | Response> {
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return fail(400, 'invalid_json');
  }
  const parsed = textSchema.safeParse(data);
  if (!parsed.success) return fail(400, 'invalid_body');

  const app = clean(parsed.data.app, MAX_APP_CHARS);
  const title = clean(parsed.data.title, MAX_TITLE_CHARS);
  const body = clean(parsed.data.body, MAX_BODY_CHARS);
  if (!title && !body) return fail(400, 'empty_message');

  const normalized = [app, title, body].join('|').toLowerCase().replace(/\s+/g, ' ');
  return { kind: 'text', app, title, body, content_hash: await sha256Hex(normalized) };
}

async function readImage(bytes: ArrayBuffer, contentType: string): Promise<Input | Response> {
  let form: FormData;
  try {
    form = await new Response(bytes, { headers: { 'Content-Type': contentType } }).formData();
  } catch {
    return fail(400, 'invalid_form');
  }
  const file = form.get('image') as File | string | null;
  if (!file || typeof file === 'string' || file.size === 0) return fail(400, 'missing_image');
  if (file.size > MAX_IMAGE_BYTES) return fail(413, 'too_large');
  if (!IMAGE_TYPES.includes(file.type)) return fail(415, 'unsupported_type');

  const data = await file.arrayBuffer();
  const text = form.get('text');
  return {
    kind: 'image',
    app: null,
    title: null,
    body: clean(typeof text === 'string' ? text : null, MAX_BODY_CHARS),
    content_hash: await sha256Hex(data),
    image: { bytes: data, type: file.type },
  };
}

// Content-Length can be absent or wrong, so count the bytes while reading.
async function readCapped(request: Request, max: number): Promise<ArrayBuffer | null> {
  if (Number(request.headers.get('Content-Length')) > max) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > max) return null;
    chunks.push(chunk);
  }
  return new Blob(chunks).arrayBuffer();
}

function clean(value: string | null | undefined, max: number): string | null {
  // toWellFormed repairs a surrogate pair that the cut splits.
  return value?.trim().slice(0, max).toWellFormed() || null;
}

function fail(status: number, error: string): Response {
  return json({ ok: false, error }, status);
}
