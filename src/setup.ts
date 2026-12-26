import { renderSVG } from 'uqr';
import { escapeHtml } from './telegram';

// Shared copies of what scripts/build_shortcuts.py makes. They hold no key: they ask for it when they are added.
const SCREENSHOT_LINK = 'https://www.icloud.com/shortcuts/42794b7fcbce4e428c8d63124299be81';
const NOTIFICATION_LINK = 'https://www.icloud.com/shortcuts/2d0eb6739aaf4eccb0bb1529c5aaec8d';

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
  .wide { display: none; }
  .pair { display: grid; gap: 1rem; }
  .pair svg { display: block; width: 13rem; height: 13rem; margin-bottom: 1rem; background: #fff; }
  .value { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem .75rem; margin-bottom: 1rem; }
  code { font: .92em ui-monospace, monospace; overflow-wrap: anywhere; }
  button, .add { font: inherit; min-height: 44px; border-radius: 6px; cursor: pointer; }
  button { padding: 0 1rem; border: 1px solid var(--soft); background: none; color: inherit; }
  .add { display: flex; align-items: center; justify-content: center; padding: .6rem 1rem; margin-bottom: .5rem; border: 1px solid var(--accent); font-weight: 600; text-align: center; text-decoration: none; }
  .add.first { background: var(--accent); color: var(--on-accent); }
  :focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
  @media (min-width: 44rem) {
    .wide { display: block; }
    .narrow { display: none; }
    .pair { grid-template-columns: 1fr 1fr; gap: 2rem; }
  }
</style>
</head>
<body>
<main>
  <h1>Connect your iPhone</h1>
  <p class="soft wide">Scan a code with your iPhone camera. The shortcut opens, and you tap Add.</p>
  <p class="soft narrow">Tap a button. The shortcut opens, and you tap Add.</p>

  <section>
    <h2>1. Add the shortcuts</h2>
    <div class="pair">
      <div>
        <div class="wide">${renderSVG(SCREENSHOT_LINK, { border: 3 })}</div>
        <a class="add first" href="${SCREENSHOT_LINK}">Add the screenshot shortcut</a>
        <p>Sends a screenshot that you share. Start with this one.</p>
      </div>
      <div>
        <div class="wide">${renderSVG(NOTIFICATION_LINK, { border: 3 })}</div>
        <a class="add" href="${NOTIFICATION_LINK}">Add the notification shortcut</a>
        <p>Sends bank notifications by itself after step 4. Needs iOS 27.</p>
      </div>
    </div>
  </section>

  <section>
    <h2>2. Answer two questions</h2>
    <p>Each shortcut asks for your app URL:</p>
    <div class="value"><code id="url">${url}</code><button type="button" id="copy">Copy URL</button></div>
    <p>Then it asks for the <code>INGEST_KEY</code> you saved when you deployed. This page is public, so it cannot show the key.</p>
    <p class="wide">To copy the URL on your phone, open <code>${url}/setup</code> there.</p>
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
