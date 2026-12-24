import { VERSION, type Env } from './env';
import { bearerOk, json } from './lib/http';
import { buildHealth } from './report';
import { activeChannels } from './sync/index';
import { telegramOn } from './telegram';

export async function handleHealth(env: Env): Promise<Response> {
  try {
    await env.DB.prepare('SELECT 1').first();
  } catch {
    return json({ ok: false }, 503);
  }
  return json({ ok: true, version: VERSION });
}

export async function handleStatus(request: Request, env: Env): Promise<Response> {
  if (!bearerOk(request, env.MCP_KEY)) return json({ ok: false, error: 'unauthorized' }, 401);
  const channels = activeChannels(env);
  return json({
    ok: true,
    version: VERSION,
    health: await buildHealth(env),
    channels: {
      sheets: channels.includes('sheets'),
      notion: channels.includes('notion'),
      telegram: telegramOn(env),
    },
  });
}
