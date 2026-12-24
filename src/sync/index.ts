import type { Env } from '../env';
import type { Channel, SyncPayload, TransactionRow } from '../types';

export function activeChannels(env: Env): Channel[] {
  throw new Error('not implemented');
}

export async function buildPayload(env: Env, tx: TransactionRow): Promise<SyncPayload> {
  throw new Error('not implemented');
}

export async function syncTransaction(env: Env, transactionId: string): Promise<void> {
  throw new Error('not implemented');
}

export async function retrySync(env: Env, limit: number): Promise<{ done: number; failed: number }> {
  throw new Error('not implemented');
}
