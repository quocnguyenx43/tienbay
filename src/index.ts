import { handleScheduled } from './cron';
import type { Env } from './env';
import { handleImageGet } from './images';
import { handleIngest } from './ingest';
import { json } from './lib/http';
import { handleMcp } from './mcp';
import { handleSetup, handleShortcut } from './setup';
import { handleHealth, handleStatus } from './status';

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    try {
      return await route(request, env, ctx);
    } catch (error) {
      console.error(error instanceof Error ? error.message : 'unknown error');
      return json({ ok: false, error: 'internal' }, 500);
    }
  },

  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    await handleScheduled(env, controller.scheduledTime);
  },
} satisfies ExportedHandler<Env>;

async function route(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const { pathname } = new URL(request.url);
  const get = request.method === 'GET';

  if (get && pathname === '/') return new Response('tienbay');
  if (get && pathname === '/health') return handleHealth(env);
  if (get && pathname === '/status') return handleStatus(request, env);
  if (request.method === 'POST' && pathname === '/ingest') return handleIngest(request, env, ctx);
  if (pathname === '/mcp') return handleMcp(request, env, ctx);

  if (get && pathname === '/setup') return handleSetup(request);

  const shortcut = get ? /^\/setup\/([\w-]+)\.shortcut$/.exec(pathname) : null;
  if (shortcut) return handleShortcut(shortcut[1]);

  const image = get ? /^\/img\/([\w-]+)$/.exec(pathname) : null;
  if (image) return handleImageGet(request, env, image[1]);

  return json({ ok: false, error: 'not_found' }, 404);
}
