import type { Env } from '../env';
import type { PushResult, SyncPayload } from '../types';

export async function pushToSheets(env: Env, p: SyncPayload): Promise<PushResult> {
  throw new Error('not implemented');
}
