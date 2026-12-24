import type { Env } from './env';
import type { MessageRow, ParseResult } from './types';

export async function parseMessage(env: Env, msg: MessageRow): Promise<ParseResult> {
  throw new Error('not implemented');
}
