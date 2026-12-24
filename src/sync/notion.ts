import type { Env } from '../env';
import type { PushResult, SyncPayload } from '../types';

export async function pushToNotion(env: Env, p: SyncPayload, attempt: number): Promise<PushResult> {
  throw new Error('not implemented');
}
