import type { Env } from './env';

export function telegramOn(env: Env): boolean {
  throw new Error('not implemented');
}

export async function sendTelegram(env: Env, html: string): Promise<boolean> {
  throw new Error('not implemented');
}

export function escapeHtml(s: string): string {
  throw new Error('not implemented');
}
