import type { Env } from './env';

export async function handleScheduled(env: Env, scheduledTimeMs: number): Promise<void> {
  throw new Error('not implemented');
}
