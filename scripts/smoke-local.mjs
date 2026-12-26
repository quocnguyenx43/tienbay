// Sends invented messages to the local app (make dev) and checks the rows. It uses real Workers AI.
// The screenshot is drawn with qlmanage, so this script needs macOS.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.loadEnvFile('.dev.vars');
const base = `http://localhost:${process.env.PORT ?? 8787}`;
const ingestAuth = { Authorization: `Bearer ${process.env.INGEST_KEY}` };
const mcpAuth = { Authorization: `Bearer ${process.env.MCP_KEY}` };

function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && `  ${detail}`}`);
  if (!ok) process.exitCode = 1;
}

async function status() {
  const response = await fetch(`${base}/status`, { headers: mcpAuth });
  if (!response.ok) throw new Error(`/status answered ${response.status}. Restart make dev after a change to .dev.vars.`);
  return response.json();
}

async function ingest(name, body, headers = {}) {
  const response = await fetch(`${base}/ingest`, { method: 'POST', headers: { ...ingestAuth, ...headers }, body });
  const result = await response.json();
  check(`send ${name}`, result.status === 'pending', JSON.stringify(result));
}

const ingestText = (name, message) => ingest(name, JSON.stringify(message), { 'Content-Type': 'application/json' });

function drawScreenshot(lines) {
  const dir = mkdtempSync(join(tmpdir(), 'tienbay-'));
  try {
    const file = join(dir, 'shot.html');
    writeFileSync(file, `<body style="background:#fff;color:#000;font:36px Helvetica">${lines.join('<br>')}</body>`);
    execFileSync('qlmanage', ['-t', '-s', '800', '-o', dir, file], { stdio: 'ignore' });
    return new Blob([readFileSync(`${file}.png`)], { type: 'image/png' });
  } finally {
    rmSync(dir, { recursive: true });
  }
}

async function listTransactions() {
  const response = await fetch(`${base}/mcp`, {
    method: 'POST',
    headers: { ...mcpAuth, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'list_transactions', arguments: { limit: 200 } },
    }),
  });
  const data = (await response.text()).split('\n').find((line) => line.startsWith('data: '));
  return JSON.parse(JSON.parse(data.slice(6)).result.content[0].text);
}

async function main() {
  const up = await fetch(`${base}/health`).then((r) => r.ok, () => false);
  if (!up) throw new Error(`No app at ${base}. Run make dev in another terminal first.`);

  const before = await status();
  if (Object.values(before.channels).some(Boolean)) {
    throw new Error('A channel (Sheets, Notion or Telegram) is on in .dev.vars. Empty it so test data stays local.');
  }

  // Random values, because the app marks a repeat inside 10 minutes as a duplicate.
  const random = (min, max) => Math.floor(min + Math.random() * (max - min)) * 1000;
  const textAmount = random(10, 500);
  const imageAmount = random(500, 1000);
  const vnd = (n) => n.toLocaleString('en-US');
  const now = new Date();
  const day = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}`;

  const noKey = await fetch(`${base}/ingest`, { method: 'POST' });
  check('request without a key is refused', noKey.status === 401);

  await ingestText('bank text', {
    app: 'VCB',
    title: 'Bien dong so du',
    body: `TK 0001xxxx9 -${vnd(textAmount)}VND luc 00:01 ${day}. SD 1,200,000VND. ND: TRAN VAN B ca phe`,
  });
  await ingestText('OTP text', {
    app: 'VCB',
    body: `Ma OTP cua ban la ${random(100, 1000) + 456}. Khong chia se cho bat ky ai.`,
  });
  const form = new FormData();
  form.set(
    'image',
    drawScreenshot([
      'VCB',
      'TK 0001xxxx9',
      `-${vnd(imageAmount)}VND`,
      `luc 00:02 ${day}`,
      'SD 1,115,000VND',
      'ND: LE THI C tra tien pho',
    ]),
    'shot.png',
  );
  await ingest('screenshot', form);

  console.log('...   waiting for the AI (up to 60 seconds)');
  const settled = (h) => h.parsed + h.ignored + h.failed - before.health.parsed - before.health.ignored - before.health.failed;
  let { health } = await status();
  for (let i = 0; i < 60 && (settled(health) < 3 || health.pending > 0); i++) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    ({ health } = await status());
  }
  const newFailure = health.failed > before.health.failed;
  if (health.pending > 0 || (newFailure && /capacity/i.test(health.last_error ?? ''))) {
    throw new Error('Workers AI is slow or busy, so this run proves nothing. Wait 2 minutes, then run make smoke again.');
  }
  check('2 parsed', health.parsed - before.health.parsed >= 2);
  check('1 ignored (OTP)', health.ignored - before.health.ignored >= 1);
  check('0 failed', !newFailure, newFailure ? health.last_error : '');

  const rows = await listTransactions();
  const textRow = rows.find((r) => r.source_kind === 'text' && r.amount === textAmount && r.direction === 'out');
  const imageRow = rows.find((r) => r.source_kind === 'image' && r.amount === imageAmount && r.direction === 'out');
  check('MCP returns the bank text row', Boolean(textRow));
  check('MCP returns the screenshot row', Boolean(imageRow));
  if (imageRow) check('image link opens', (await fetch(imageRow.image)).ok);

  const cron = await fetch(`${base}/cdn-cgi/local/scheduled`);
  check('hourly job runs', cron.ok);

  const show = ['source_kind', 'occurred_at', 'direction', 'amount', 'balance', 'counterparty', 'memo', 'category'];
  console.table([textRow, imageRow].filter(Boolean), show);
  if (imageRow) console.log(`Screenshot: ${imageRow.image}`);
}

main().catch((error) => {
  console.error(`FAIL  ${error.message}`);
  process.exitCode = 1;
});
