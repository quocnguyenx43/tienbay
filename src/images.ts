import type { Env } from './env';

export async function putImage(env: Env, messageId: string, bytes: ArrayBuffer, contentType: string): Promise<string> {
  throw new Error('not implemented');
}

export async function getImage(env: Env, key: string): Promise<{ bytes: ArrayBuffer; contentType: string } | null> {
  throw new Error('not implemented');
}

export async function imageUrl(env: Env, appUrl: string, messageId: string): Promise<string> {
  throw new Error('not implemented');
}

export async function handleImageGet(request: Request, env: Env, messageId: string): Promise<Response> {
  throw new Error('not implemented');
}
