import { renderSVG } from 'uqr';
import { escapeHtml } from './telegram';

// Sends the text or the picture. It holds no key: it asks for it when it is added.
const TIENBAY_LINK = 'https://www.icloud.com/shortcuts/94361a1c1b4a48799e1f432f2ff3c29c';
// Holds the notification trigger and runs the shortcut named "tienbay".
const AUTOMATION_LINK = 'https://www.icloud.com/shortcuts/cc4c1daf2e1f4fe788fd7a35e7603050';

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
  p { margin: 0 0 1rem; }
  a { color: var(--accent); }
  section { border-top: 1px dashed var(--line); padding: 1.75rem 0 .75rem; }
  .soft { color: var(--soft); }
  .wide { display: none; }
  .qr svg { display: block; width: 13rem; height: 13rem; margin-bottom: 1.75rem; background: #fff; }
  .value { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem .75rem; margin-bottom: 1rem; }
  code { font: .92em ui-monospace, monospace; overflow-wrap: anywhere; }
  button, .add { font: inherit; min-height: 44px; border-radius: 6px; cursor: pointer; }
  button { padding: 0 1rem; border: 1px solid var(--soft); background: none; color: inherit; }
  .add { display: flex; align-items: center; justify-content: center; padding: .6rem 1rem; margin-bottom: 1rem; border: 1px solid var(--accent); font-weight: 600; text-align: center; text-decoration: none; }
  .add.first { background: var(--accent); color: var(--on-accent); }
  :focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; }
  @media (min-width: 44rem) {
    .wide { display: block; }
  }
</style>
</head>
<body>
<main>
  <h1>Connect your iPhone</h1>
  <div class="wide">
    <p class="soft">Scan this code with your iPhone camera. This page opens there, with a button for each step.</p>
    <div class="qr">${renderSVG(`${origin}/setup`, { border: 3 })}</div>
  </div>

  <section>
    <h2>1. Add tienbay</h2>
    <p>It asks for two things. The first is your app URL:</p>
    <div class="value"><code id="url">${url}</code><button type="button" id="copy">Copy URL</button></div>
    <p>The second is the <code>INGEST_KEY</code> you saved when you deployed. This page is public, so it cannot show the key.</p>
    <a class="add first" href="${TIENBAY_LINK}">Add tienbay</a>
    <p>Keep the name tienbay, because the automation looks for it.</p>
  </section>

  <section>
    <h2>2. Add the automation</h2>
    <p>It runs tienbay when your bank sends a notification. Needs iOS 27.</p>
    <a class="add first" href="${AUTOMATION_LINK}">Add the automation</a>
    <p>iOS adds it switched off. Open tienbay-automation in Shortcuts, tap Automation, choose your bank apps, and turn it on.</p>
  </section>

  <section>
    <h2>3. Try it</h2>
    <p>Make a small transfer. A notification with <code>"ok":true</code> means that the message arrived. If it says <code>unauthorized</code>, the key is wrong: open tienbay and paste it again.</p>
    <p>You can also open a screenshot of a bank message, tap Share, then tienbay. This works on older iPhones too.</p>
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
