import type { Env } from './env';

export async function handleHealth(env: Env): Promise<Response> {
  throw new Error('not implemented');
}

export async function handleStatus(request: Request, env: Env): Promise<Response> {
  throw new Error('not implemented');
}
