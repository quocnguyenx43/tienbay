import { beforeEach, describe, expect, it, vi } from 'vitest';
import { VERSION } from '../src/env';
import type { Health } from '../src/types';
import { makeEnv, resetDb } from './helpers';

const health: Health = {
  date: '2026-12-24',
  received: 1,
  parsed: 1,
  ignored: 0,
  duplicate: 0,
  pending: 0,
  failed: 0,
  failed_total: 0,
  needs_review: 0,
  sync_backlog: 0,
  sync_failed: 0,
  last_message_at: null,
  last_error: null,
};

vi.mock('../src/report', () => ({ buildHealth: vi.fn() }));
vi.mock('../src/sync/index', () => ({ activeChannels: vi.fn() }));
vi.mock('../src/telegram', () => ({ telegramOn: vi.fn() }));

// The pool preloads `main` with the real modules, so load them again to get the mocks.
vi.resetModules();
const { handleHealth, handleStatus } = await import('../src/status');
const { buildHealth } = await import('../src/report');
const { activeChannels } = await import('../src/sync/index');
const { telegramOn } = await import('../src/telegram');

const status = (authorization?: string, env = makeEnv()) =>
  handleStatus(
    new Request('https://app.test/status', { headers: authorization ? { Authorization: authorization } : {} }),
    env,
  );

beforeEach(async () => {
  await resetDb();
  vi.clearAllMocks();
  vi.mocked(buildHealth).mockResolvedValue(health);
  vi.mocked(activeChannels).mockReturnValue(['notion']);
  vi.mocked(telegramOn).mockReturnValue(true);
});

describe('GET /health', () => {
  it('answers on an empty database with any secrets', async () => {
    const response = await handleHealth(makeEnv({ INGEST_KEY: '', MCP_KEY: 'ü%&', NOTION_TOKEN: 'random' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, version: VERSION });
  });

  it('returns 503 when D1 fails', async () => {
    const DB = {
      prepare: () => ({
        first: async () => {
          throw new Error('D1 down');
        },
      }),
    } as unknown as D1Database;
    const response = await handleHealth(makeEnv({ DB }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false });
  });
});

describe('GET /status', () => {
  it.each([undefined, 'Bearer nope', 'Bearer test-ingest'])('returns 401 for %s', async (authorization) => {
    const response = await status(authorization);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ ok: false, error: 'unauthorized' });
    expect(buildHealth).not.toHaveBeenCalled();
  });

  it('returns 401 when MCP_KEY is not set', async () => {
    expect((await status('Bearer x', makeEnv({ MCP_KEY: '' }))).status).toBe(401);
  });

  it('returns the health and the channels', async () => {
    const response = await status('Bearer test-mcp');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      version: VERSION,
      health,
      channels: { sheets: false, notion: true, telegram: true },
    });
  });
});
