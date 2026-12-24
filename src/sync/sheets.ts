import type { Env } from '../env';
import type { PushResult, SyncPayload } from '../types';

const TIMEOUT_MS = 10_000;
const NOT_JSON = 'Sheets: reply is not JSON: is the web app access set to Anyone?';

export async function pushToSheets(env: Env, p: SyncPayload): Promise<PushResult> {
  const { SHEETS_WEBHOOK_URL: url, SHEETS_SECRET: secret } = env;
  if (!url || !secret) return { ok: false, error: 'Sheets: not configured' };
  try {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
    let response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret, ...p }),
      redirect: 'manual',
      signal,
    });
    // Apps Script serves the reply of doPost from a one-time URL that must be read with GET.
    if (response.status >= 300 && response.status < 400) {
      const target = googleUrl(response.headers.get('Location'), url);
      if (!target) return { ok: false, error: `Sheets: HTTP ${response.status} redirect to an unexpected address` };
      response = await fetch(target, { method: 'GET', redirect: 'manual', signal });
    }
    const text = await response.text();
    let reply: { ok?: unknown; error?: unknown } | null;
    try {
      reply = JSON.parse(text);
    } catch {
      return { ok: false, error: `${NOT_JSON} (HTTP ${response.status})` };
    }
    if (reply?.ok === true) return { ok: true };
    const reason = typeof reply?.error === 'string' ? reply.error.replaceAll(secret, '***') : 'ok is not true';
    return { ok: false, error: `Sheets: ${reason}`.slice(0, 300) };
  } catch (error) {
    // The thrown message is dropped because it can hold the webhook URL.
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    return { ok: false, error: timedOut ? 'Sheets: timeout' : 'Sheets: network error' };
  }
}

function googleUrl(location: string | null, base: string): string | null {
  if (!location) return null;
  const target = new URL(location, base);
  const trusted = ['google.com', 'googleusercontent.com'].some(
    (domain) => target.hostname === domain || target.hostname.endsWith(`.${domain}`),
  );
  return target.protocol === 'https:' && trusted ? target.href : null;
}
