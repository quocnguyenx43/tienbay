import { renderSVG } from 'uqr';
import { HEADING_FONT, PLANE_ICON } from './brand';
import { escapeHtml } from './telegram';

// Sends notifications and screenshots, with the notification automation inside. It holds no key: it asks for it when it is added.
const TIENBAY_LINK = 'https://www.icloud.com/shortcuts/730426cd4a654a4f8ded3aed312ba44b';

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
      'Content-Security-Policy': `default-src 'none'; style-src 'nonce-${nonce}'; font-src data:; img-src data:; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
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
<meta name="theme-color" content="#0b6148">
<title>Connect your iPhone to tienbay</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(PLANE_ICON)}">
<style nonce="${nonce}">
  @font-face { font-family: Phudu; font-weight: 800; src: url(${HEADING_FONT}) format("woff2"); }
  :root { --green: #0b6148; --paper: #f4f2e8; --ink: #1d2421; --line: #cdc9ba; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 17px/1.55 system-ui, sans-serif; }
  header { background: var(--green); color: var(--paper); }
  header > div, main { max-width: 46rem; margin: 0 auto; padding: 1.25rem 1.25rem 2.5rem; }
  .name { display: flex; align-items: center; gap: .6rem; margin: 0 0 2.25rem; font-weight: 600; }
  .name svg { width: 2rem; height: 2rem; border-radius: 7px; box-shadow: 0 0 0 1px #ffffff40; }
  h1, h2 { font-family: Phudu, system-ui, sans-serif; font-weight: 800; line-height: 1; }
  h1 { margin: 0; font-size: clamp(2.9rem, 11vw, 5rem); letter-spacing: -.01em; text-wrap: balance; }
  h2 { margin: 0 0 1rem; font-size: 1.9rem; }
  p { margin: 0 0 1rem; }
  section { padding: 1.75rem 0 .75rem; }
  section + section { border-top: 1px solid var(--line); }
  .wide { display: none; }
  .qr svg { display: block; width: 14rem; height: 14rem; margin-bottom: 1.25rem; border-radius: 6px; background: #fff; }
  .value { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem .75rem; margin-bottom: 1rem; }
  code { font: .92em ui-monospace, SFMono-Regular, Menlo, monospace; overflow-wrap: anywhere; }
  button, .add { font: inherit; font-weight: 600; min-height: 44px; border-radius: 4px; cursor: pointer; }
  button { padding: 0 1rem; border: 1px solid var(--ink); background: none; color: inherit; }
  .add { display: flex; align-items: center; justify-content: center; min-height: 3.5rem; margin-bottom: 1.25rem; background: var(--green); color: var(--paper); text-decoration: none; }
  :focus-visible { outline: 3px solid var(--green); outline-offset: 3px; }
  @media (min-width: 44rem) {
    .wide { display: block; }
    .narrow { display: none; }
  }
</style>
</head>
<body>
<header>
  <div>
    <p class="name">${PLANE_ICON}tienbay</p>
    <h1>Connect your iPhone</h1>
  </div>
</header>
<main>
  <section>
    <h2>1. Add tienbay</h2>
    <div class="wide">
      <p>Scan this code with your iPhone camera.</p>
      <div class="qr">${renderSVG(TIENBAY_LINK, { border: 3 })}</div>
    </div>
    <a class="add narrow" href="${TIENBAY_LINK}">Add tienbay</a>
    <p>The shortcut asks for your app URL:</p>
    <div class="value"><code id="url">${url}</code><button type="button" id="copy">Copy URL</button></div>
    <p>Then it asks for the <code>INGEST_KEY</code> you saved when you deployed. This page is public, so it cannot show the key.</p>
  </section>

  <section>
    <h2>2. Turn it on</h2>
    <p>iOS adds the automation switched off. In Shortcuts, open tienbay, tap Automation, check your bank apps, and turn it on. Needs iOS 27.</p>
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
