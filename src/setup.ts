import { renderSVG } from 'uqr';
import { json } from './lib/http';
import notification from './shortcuts/tienbay-notification.bin';
import screenshot from './shortcuts/tienbay-screenshot.bin';
import { escapeHtml } from './telegram';

// Built and signed by scripts/build_shortcuts.py. They hold no key: they ask for it when they are added.
const SHORTCUTS = new Map<string, ArrayBuffer>([
  ['tienbay-screenshot', screenshot],
  ['tienbay-notification', notification],
]);

export function handleShortcut(name: string): Response {
  const file = SHORTCUTS.get(name);
  if (!file) return json({ ok: false, error: 'not_found' }, 404);
  return new Response(file, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${name}.shortcut"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

// Public on purpose, so it must never show a key.
export function handleSetup(request: Request): Response {
  const url = new URL(request.url);
  // The user copies this address into the shortcuts, which send the key to it, so it must be https.
  if (url.protocol === 'http:' && url.hostname !== 'localhost') {
    url.protocol = 'https:';
    return Response.redirect(url.href, 301);
  }
  const { origin } = url;
  const nonce = crypto.randomUUID();
  return new Response(page(origin, nonce), {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

function page(origin: string, nonce: string): string {
  const url = escapeHtml(origin);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Connect your iPhone to tienbay</title>
<style nonce="${nonce}">
  :root { color-scheme: light dark; --paper: #f6f4ec; --ink: #1d2421; --soft: #56605b; --line: #cdc9ba; --accent: #0b6148; --on-accent: #fff; }
  @media (prefers-color-scheme: dark) {
    :root { --paper: #161b19; --ink: #ecebe3; --soft: #a5aea9; --line: #3a423e; --accent: #7fd3b2; --on-accent: #10201a; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 17px/1.55 system-ui, sans-serif; }
  main { max-width: 44rem; margin: 0 auto; padding: 2.5rem 1.25rem 4rem; }
  h1 { font-size: 2rem; line-height: 1.15; margin: 0 0 .5rem; }
  h2 { font-size: 1.2rem; margin: 0 0 .5rem; }
  p, ol { margin: 0 0 1rem; }
  ol { padding-left: 1.4rem; }
  li { margin-bottom: .4rem; }
  a { color: var(--accent); }
  section { border-top: 1px dashed var(--line); padding: 1.75rem 0 .75rem; }
  .soft { color: var(--soft); }
  .scan { display: none; }
  .scan svg { display: block; width: 13rem; height: 13rem; background: #fff; }
  .value { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem .75rem; margin-bottom: 1rem; }
  code { font: .92em ui-monospace, monospace; overflow-wrap: anywhere; }
  button, .add { font: inherit; min-height: 44px; border-radius: 6px; cursor: pointer; }
  button { padding: 0 1rem; border: 1px solid var(--soft); background: none; color: inherit; }
  .add { display: flex; align-items: center; justify-content: center; padding: .6rem 1rem; margin-bottom: .5rem; border: 1px solid var(--accent); font-weight: 600; text-align: center; text-decoration: none; }
  .add.first { background: var(--accent); color: var(--on-accent); }
  :focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
  @media (min-width: 44rem) {
    .scan { display: grid; grid-template-columns: auto 1fr; gap: 2rem; align-items: center; }
    .add { display: inline-flex; margin-right: .5rem; }
  }
</style>
</head>
<body>
<main>
  <h1>Connect your iPhone</h1>
  <p class="soft">Two shortcuts send your bank messages to this app. Adding them takes a few minutes.</p>

  <section class="scan">
    ${renderSVG(`${origin}/setup`, { border: 3 })}
    <div>
      <h2>Scan this with your iPhone camera</h2>
      <p>This same page opens on your phone. Do the steps below there.</p>
    </div>
  </section>

  <section>
    <h2>1. Have two values ready</h2>
    <p>Each shortcut asks for them when you add it. The first is your app URL:</p>
    <div class="value"><code id="url">${url}</code><button type="button" id="copy">Copy URL</button></div>
    <p>The second is the <code>INGEST_KEY</code> you saved when you deployed. This page is public, so it cannot show the key.</p>
  </section>

  <section>
    <h2>2. Add the shortcuts</h2>
    <p><a class="add first" href="/setup/tienbay-screenshot.shortcut">Download the screenshot shortcut</a><a class="add" href="/setup/tienbay-notification.shortcut">Download the notification shortcut</a></p>
    <p>Open each file from Downloads in Safari, tap Add Shortcut, then paste the two values. The notification shortcut needs iOS 27.</p>
  </section>

  <section>
    <h2>3. Send a screenshot</h2>
    <p>Open a screenshot of a bank message, tap Share, then tienbay-screenshot. The answer contains <code>"ok":true</code> when it arrived. If it says <code>unauthorized</code>, the key is wrong: open the shortcut and paste it again.</p>
  </section>

  <section>
    <h2>4. Let notifications send themselves</h2>
    <p>Apple wants you to set this up by hand, once for each bank app:</p>
    <ol>
      <li>In Shortcuts, open Automation and make a new one: When I receive a notification from your bank app.</li>
      <li>Choose Run Immediately and turn off Notify When Run.</li>
      <li>Add a Text action with the bank name, then the title and the body of the notification.</li>
      <li>Add Run Shortcut, choose tienbay-notification, and give it that text as input.</li>
    </ol>
  </section>
</main>
<script nonce="${nonce}">
  const button = document.getElementById('copy');
  const url = document.getElementById('url');
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(url.textContent);
      button.textContent = 'Copied';
    } catch {
      getSelection().selectAllChildren(url);
      button.textContent = 'Selected, now copy it';
    }
  });
</script>
</body>
</html>`;
}
