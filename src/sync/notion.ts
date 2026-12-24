import { getSetting } from '../db';
import type { Env } from '../env';
import type { PushResult, SyncPayload } from '../types';

const NOTION_VERSION = '2026-12-01';
const API = 'https://api.notion.com/v1';
const TIMEOUT_MS = 10_000;
const DATA_SOURCE_KEY = 'notion_data_source_id';

const PROPERTIES = {
  Memo: { title: {} },
  ID: { rich_text: {} },
  Time: { date: {} },
  Bank: { select: {} },
  Direction: { select: {} },
  Amount: { number: {} },
  Balance: { number: {} },
  Counterparty: { rich_text: {} },
  Category: { select: {} },
  Image: { url: {} },
};

// Carries a message that is safe to store in sync_state.last_error.
class NotionError extends Error {
  constructor(
    message: string,
    readonly status = 0,
  ) {
    super(message);
  }
}

export async function pushToNotion(env: Env, p: SyncPayload, attempt: number): Promise<PushResult> {
  if (!env.NOTION_TOKEN || !env.NOTION_PAGE_ID) return { ok: false, error: 'Notion: not configured' };
  try {
    const dataSourceId = (await getSetting(env.DB, DATA_SOURCE_KEY)) ?? (await createDatabase(env));
    try {
      // An earlier attempt may have created the page and lost the reply.
      if (attempt > 0) {
        const found = await call(env, 'POST', `/data_sources/${dataSourceId}/query`, {
          filter: { property: 'ID', rich_text: { equals: p.id } },
          page_size: 1,
        });
        if (found.results?.[0]?.id) return { ok: true, remoteId: found.results[0].id };
      }
      const page = await call(env, 'POST', '/pages', {
        parent: { type: 'data_source_id', data_source_id: dataSourceId },
        properties: pageProperties(p),
      });
      return { ok: true, remoteId: page.id };
    } catch (error) {
      if (error instanceof NotionError && error.status === 404) {
        await env.DB.prepare('DELETE FROM settings WHERE key = ?').bind(DATA_SOURCE_KEY).run();
      }
      throw error;
    }
  } catch (error) {
    if (error instanceof NotionError) return { ok: false, error: error.message };
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    return { ok: false, error: timedOut ? 'Notion: timeout' : 'Notion: network error' };
  }
}

async function createDatabase(env: Env): Promise<string> {
  const database = await call(env, 'POST', '/databases', {
    parent: { type: 'page_id', page_id: env.NOTION_PAGE_ID },
    title: richText('tienbay'),
    initial_data_source: { properties: PROPERTIES },
  });
  const id: string | undefined =
    database.data_sources?.[0]?.id ?? (await call(env, 'GET', `/databases/${database.id}`)).data_sources?.[0]?.id;
  if (!id) throw new NotionError('Notion: the new database has no data source');
  // Two first pushes can run at the same time; the first stored ID wins so that all rows go to one database.
  await env.DB.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)').bind(DATA_SOURCE_KEY, id).run();
  return (await getSetting(env.DB, DATA_SOURCE_KEY)) ?? id;
}

async function call(env: Env, method: 'GET' | 'POST', path: string, body?: unknown): Promise<any> {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.NOTION_TOKEN}`,
      'Notion-Version': NOTION_VERSION,
      'Content-Type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data: any = await response.json().catch(() => null);
  if (response.ok && data) return data;

  const { status } = response;
  if (status === 401) {
    throw new NotionError('Notion 401: check NOTION_TOKEN and that the connection is added to the page', status);
  }
  if (status === 404) {
    throw new NotionError('Notion 404: check NOTION_PAGE_ID and that the connection is added to the page', status);
  }
  if (status === 429) throw new NotionError('Notion 429: rate limited', status);
  const detail = [data?.code, data?.message].filter(Boolean).join(' ').replaceAll(env.NOTION_TOKEN!, '***');
  throw new NotionError(`Notion ${status}: ${detail || 'unreadable reply'}`.slice(0, 300), status);
}

function pageProperties(p: SyncPayload) {
  return {
    Memo: { title: richText(p.memo || p.counterparty || `${p.bank} ${p.direction}`) },
    ID: { rich_text: richText(p.id) },
    Time: { date: { start: p.time } },
    Bank: { select: option(p.bank) },
    Direction: { select: option(p.direction) },
    Amount: { number: p.amount },
    Balance: { number: p.balance },
    Counterparty: { rich_text: richText(p.counterparty) },
    Category: { select: option(p.category) },
    Image: { url: p.image },
  };
}

function richText(value: string | null) {
  return value ? [{ type: 'text', text: { content: cut(value, 2000) } }] : [];
}

// Notion rejects a comma in a select option name.
function option(value: string) {
  const name = cut(value.replaceAll(',', ' ').trim(), 100);
  return name ? { name } : null;
}

// Do not leave half of a surrogate pair at the cut.
function cut(value: string, max: number): string {
  return value.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');
}
