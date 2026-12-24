import type { Env } from './env';
import type { Health } from './types';

export async function buildHealth(env: Env, localDate?: string): Promise<Health> {
  throw new Error('not implemented');
}

export async function buildDailyReport(env: Env, localDate: string): Promise<string> {
  throw new Error('not implemented');
}
