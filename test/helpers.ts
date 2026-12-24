/*
 * Shared test setup. Tests run inside workerd with a real local D1 (migrations applied) and a local KV.
 *
 *   makeEnv(overrides)  a fresh Env with INGEST_KEY "test-ingest" and MCP_KEY "test-mcp"; no channel is on
 *   fakeAi(impl)        an AI binding whose run() is a vi.fn; without it, AI.run throws
 *   resetDb()           empties the four tables; KV is not cleared, so use distinct keys
 *
 * Outgoing fetch: vi.spyOn(globalThis, 'fetch'), then vi.restoreAllMocks() in afterEach.
 * For ctx: createExecutionContext() and waitOnExecutionContext(ctx) from 'cloudflare:test'.
 *
 * Example:
 *
 *   beforeEach(resetDb);
 *   it('parses', async () => {
 *     const AI = fakeAi(async () => ({ response: '{"is_transaction": false}' }));
 *     const env = makeEnv({ AI, TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1' });
 *     await parseMessage(env, msg);
 *     expect(AI.run).toHaveBeenCalledOnce();
 *   });
 */
import { env } from 'cloudflare:test';
import { vi, type Mock } from 'vitest';
import type { Env } from '../src/env';

type AiRun = (model: string, input: any, options?: any) => Promise<unknown>;
export type FakeAi = Ai & { run: Mock<AiRun> };

export function fakeAi(impl: AiRun): FakeAi {
  return { run: vi.fn(impl) } as unknown as FakeAi;
}

export function makeEnv(overrides: Partial<Env> = {}): Env {
  const { DB, IMAGES } = env as unknown as Env;
  return {
    DB,
    IMAGES,
    AI: fakeAi(async () => {
      throw new Error('AI.run is not faked');
    }),
    INGEST_KEY: 'test-ingest',
    MCP_KEY: 'test-mcp',
    ...overrides,
  };
}

export async function resetDb(): Promise<void> {
  const { DB } = env as unknown as Env;
  await DB.batch(
    ['messages', 'transactions', 'sync_state', 'settings'].map((table) => DB.prepare(`DELETE FROM ${table}`)),
  );
}
