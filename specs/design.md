# tienbay: Implementation Design

This file is the contract for all implementation agents. `specs/spec.md` says what the app does; this file says how the code is split. Where they differ, this file wins. The `specs/` folder is ignored by git.

## 1. Stack and Rules

- TypeScript, Cloudflare Workers, ES modules. No web framework: a small router in `src/index.ts`.
- Dependencies: `zod` (validation), `agents` plus the MCP SDK it needs (MCP endpoint). Dev: `wrangler`, `typescript`, `vitest`, `@cloudflare/vitest-pool-workers` (if it works; otherwise plain `vitest` with mocks).
- Target: Workers Free plan. No Durable Objects, no Queues, no R2.
- Keep code plain and small. No speculative helpers, no classes where a function is enough.
- Each agent edits ONLY the files it owns (section 7). If you need a query that `src/db.ts` does not have, write the SQL in your own module. Do not edit `src/db.ts`, `src/types.ts`, `src/env.ts`, `src/lib/*`, `src/index.ts`, `package.json` or `wrangler.jsonc` unless you own them. If a contract here is wrong or not possible, keep the exported signature, do the closest correct thing, and say so in your final report.
- Do not run `npm install <new package>`. All dependencies are installed by the scaffold task. If one is missing, report it.
- Never log secrets, tokens, or full message bodies. Never put a secret in a URL.
- No comments that restate the code. A comment explains a non-obvious reason.
- Every module has unit tests in `test/<module>.test.ts`. `npm run typecheck` and `npm test` must pass before you finish. Run only your own test file while you work (`npx vitest run test/<module>.test.ts`), then the full suite once at the end; other agents work in the same folder at the same time, so a failure in a file you do not own is not yours to fix: report it.
- Do not run `git` commands that change state (add, commit, stash, checkout, reset). The orchestrator commits.
- Do not deploy. Do not call real external services (Notion, Google, Telegram, Workers AI). Tests mock `fetch` and `env.AI`.

## 2. File Map

```text
wrangler.jsonc            bindings DB (D1), IMAGES (KV), AI; cron "0 * * * *"; vars
package.json              scripts: dev, deploy, typecheck, test
Makefile                  dev, test, typecheck, deploy, migrate-local (wrap npm scripts)
migrations/0001_init.sql
src/index.ts              fetch router + scheduled entry
src/env.ts                Env type + config getters
src/types.ts              shared types
src/db.ts                 all shared D1 queries
src/lib/http.ts           json(), bearerOk()
src/lib/crypto.ts         sha256Hex(), hmacHex(), timingSafeEqual(), newId()
src/lib/time.ts           timezone helpers
src/ingest.ts             POST /ingest
src/images.ts             KV image store + GET /img/:id
src/status.ts             GET /health, GET /status
src/parse.ts              Workers AI call -> ParsedTransaction
src/pipeline.ts           message -> transaction -> sync rows
src/sync/index.ts         channel selection, push, retry
src/sync/sheets.ts        Google Sheets (Apps Script web app)
src/sync/notion.ts        Notion API
src/telegram.ts           sendMessage
src/report.ts             health numbers + daily report text
src/cron.ts               hourly job
src/mcp.ts                /mcp endpoint
integrations/sheets.gs    Apps Script the user pastes into the sheet
shortcuts/README.md       how to build the two iPhone Shortcuts
appflare/appflare.jsonc   catalog manifest (copied to appflare/catalog at submission)
.dev.vars.example         secrets list for local dev and the Deploy button
README.md, LICENSE (MIT)
test/*.test.ts
```

## 3. Environment

```ts
export interface Env {
  DB: D1Database;
  IMAGES: KVNamespace;
  AI: Ai;
  INGEST_KEY: string;
  MCP_KEY: string;
  SHEETS_WEBHOOK_URL?: string;
  SHEETS_SECRET?: string;
  NOTION_TOKEN?: string;
  NOTION_PAGE_ID?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  TIMEZONE?: string;             // default "Asia/Ho_Chi_Minh"
  REPORT_HOUR?: string;          // default "21"
  PARSE_MODEL?: string;          // default "@cf/google/gemma-4-26b-a4b-it"
  CATEGORIES?: string;           // comma list; default below
  IMAGE_RETENTION_DAYS?: string; // default "90"
}
```

`src/env.ts` exports `getConfig(env): Config` with parsed values: `{ timezone, reportHour, parseModel, categories: string[], imageRetentionDays }`. Default categories: `Food, Transport, Shopping, Bills, Health, Entertainment, Transfer, Income, Other`. An empty-string secret counts as not set.

## 4. Data Model

All timestamps in D1 are UTC ISO 8601 strings with `Z` (`2026-12-24T05:31:00.000Z`). Local time is computed only for output. Money is an integer in VND.

```sql
CREATE TABLE messages (
  id TEXT PRIMARY KEY,                 -- msg_<id>
  received_at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('text','image')),
  app TEXT, title TEXT, body TEXT,
  image_key TEXT,                      -- KV key, when an image was sent
  content_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','parsed','ignored','duplicate','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT, model TEXT,
  transaction_id TEXT                  -- set when parsed (new or merged)
);
CREATE INDEX idx_messages_status ON messages(status, received_at);
CREATE INDEX idx_messages_hash ON messages(content_hash, received_at);

CREATE TABLE transactions (
  id TEXT PRIMARY KEY,                 -- tx_<id>
  message_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  bank TEXT NOT NULL,
  account_tail TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  amount INTEGER NOT NULL,
  balance INTEGER,
  counterparty TEXT, memo TEXT,
  category TEXT NOT NULL,
  confidence REAL NOT NULL,
  needs_review INTEGER NOT NULL DEFAULT 0,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('text','image')),
  image_key TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_tx_occurred ON transactions(occurred_at);
CREATE INDEX idx_tx_match ON transactions(direction, amount, occurred_at);

CREATE TABLE sync_state (
  transaction_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('sheets','notion')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  remote_id TEXT, last_error TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (transaction_id, channel)
);
CREATE INDEX idx_sync_status ON sync_state(status, updated_at);

CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
```

`sync_state.status`: `pending` = not sent yet or will be retried; `failed` = gave up after 5 attempts; `done` = sent.

Settings keys in use: `app_url` (origin of the last `/ingest` request, used to build image links in cron), `notion_data_source_id`, `last_report_date`, `last_alert_date_parse`, `last_alert_date_sync` (local dates `YYYY-MM-DD`).

## 5. Shared Types (`src/types.ts`)

```ts
export type MessageKind = 'text' | 'image';
export type MessageStatus = 'pending' | 'parsed' | 'ignored' | 'duplicate' | 'failed';
export type Direction = 'in' | 'out';
export type Channel = 'sheets' | 'notion';
export type SyncStatus = 'pending' | 'done' | 'failed';

export interface MessageRow { /* columns of messages, snake_case as in SQL */ }
export interface TransactionRow { /* columns of transactions; needs_review is 0 | 1 */ }
export interface SyncStateRow { /* columns of sync_state */ }

// What the model must return, after validation and normalization.
export interface ParsedTransaction {
  is_transaction: true;
  bank: string;            // upper-case short code
  account_tail: string | null;
  direction: Direction;
  amount: number;          // positive integer VND
  balance: number | null;
  occurred_at: string;     // UTC ISO; falls back to received_at
  counterparty: string | null;
  memo: string | null;
  category: string;        // one of config.categories; unknown -> "Other"
  confidence: number;      // 0..1
}

export type ParseResult =
  | { kind: 'transaction'; tx: ParsedTransaction; model: string }
  | { kind: 'not_transaction'; model: string }
  | { kind: 'error'; error: string; model: string };

// One row as sent to a sync channel.
export interface SyncPayload {
  id: string; time: string;          // local ISO with offset, e.g. 2026-12-24T12:31:00+07:00
  bank: string; direction: Direction; amount: number; balance: number | null;
  counterparty: string | null; memo: string | null; category: string;
  image: string | null;              // signed link or null
}

export type PushResult = { ok: true; remoteId?: string } | { ok: false; error: string };

export interface Health {
  date: string;                      // local date the counts are for
  received: number; parsed: number; ignored: number; duplicate: number;
  pending: number; failed: number;   // messages received on that date, by status
  failed_total: number;              // all messages with status failed
  needs_review: number;              // transactions created on that date
  sync_backlog: number;              // sync_state rows with status pending
  sync_failed: number;               // sync_state rows with status failed
  last_message_at: string | null;    // UTC ISO
  last_error: string | null;
}
```

## 6. Module Contracts

Constants live in the module that uses them: `DUPLICATE_WINDOW_MIN = 10`, `MERGE_WINDOW_MIN = 10`, `MAX_PARSE_ATTEMPTS = 3`, `MAX_SYNC_ATTEMPTS = 5`, `MAX_PARSE_PER_RUN = 5`, `MAX_SYNC_PER_RUN = 15`, `REVIEW_CONFIDENCE = 0.6`, `MAX_IMAGE_BYTES = 4 * 1024 * 1024`. The per-run caps exist because a free-plan invocation may make only 50 subrequests.

### `src/lib/*`

```ts
// http.ts
export function json(data: unknown, status = 200): Response;
export function bearerOk(request: Request, expected: string | undefined): boolean; // false when expected is empty; timing-safe
// crypto.ts
export async function sha256Hex(data: string | ArrayBuffer): Promise<string>;
export async function hmacHex(key: string, data: string): Promise<string>;
export function timingSafeEqual(a: string, b: string): boolean;
export function newId(prefix: 'msg' | 'tx'): string; // sortable by time: prefix + base36 time + random
// time.ts
export function nowIso(): string;
export function localDate(utcIso: string, tz: string): string;            // "2026-12-24"
export function localHour(utcIso: string, tz: string): number;            // 0..23
export function toLocalIso(utcIso: string, tz: string): string;           // with offset
export function localToUtcIso(local: string, tz: string): string | null;  // "2026-12-24T12:31[:ss]" -> UTC ISO; null when not valid
export function dayBoundsUtc(localDate: string, tz: string): { start: string; end: string }; // [start, end)
```

### `src/db.ts`

Plain functions that take `db: D1Database` first. At least:

```ts
insertMessage(db, row: MessageRow): Promise<void>
getMessage(db, id): Promise<MessageRow | null>
findRecentMessageByHash(db, hash, sinceIso): Promise<MessageRow | null>   // status != 'duplicate'
updateMessage(db, id, patch: Partial<MessageRow>): Promise<void>
listMessagesToRetry(db, maxAttempts, limit): Promise<MessageRow[]>       // pending or failed, attempts < maxAttempts, oldest first
insertTransaction(db, row: TransactionRow): Promise<void>
getTransaction(db, id): Promise<TransactionRow | null>
findMergeCandidate(db, direction, amount, fromIso, toIso, otherSourceKind: MessageKind): Promise<TransactionRow | null>
setTransactionImage(db, id, imageKey): Promise<void>
listTransactions(db, f: { from?: string; to?: string; category?: string; direction?: Direction; bank?: string; query?: string; limit?: number }): Promise<TransactionRow[]> // from/to are UTC ISO, newest first, limit default 50 max 200; query matches memo or counterparty with LIKE
upsertSyncState(db, transactionId, channel): Promise<void>               // INSERT OR IGNORE, status pending
insertMissingSyncRows(db, channel, nowIso): Promise<number>              // for every transaction with no row for this channel
listSyncToRetry(db, channels: Channel[], maxAttempts, limit): Promise<SyncStateRow[]> // status pending, oldest first
markSync(db, transactionId, channel, r: { status: SyncStatus; remoteId?: string; error?: string; attempts: number }): Promise<void>
getSetting(db, key): Promise<string | null>
setSetting(db, key, value): Promise<void>
```

### `src/index.ts`

```text
GET  /health        -> status.handleHealth          no auth
GET  /              -> 200 text "tienbay"           no auth, no data
POST /ingest        -> ingest.handleIngest          Bearer INGEST_KEY
GET  /img/:id       -> images.handleImageGet        ?sig=
GET  /status        -> status.handleStatus          Bearer MCP_KEY
ANY  /mcp           -> mcp.handleMcp                Bearer MCP_KEY
scheduled           -> cron.handleScheduled
other               -> 404 JSON
```

Auth is checked inside each handler, not in the router. An uncaught error returns 500 JSON `{ ok: false, error: "internal" }` and logs only the error message.

### `src/ingest.ts` (agent A)

`export async function handleIngest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response>`

1. `bearerOk(request, env.INGEST_KEY)` or 401.
2. JSON body `{ app?, title?, body? }` -> kind `text`; at least one of `title` or `body` must be non-empty, else 400. Multipart form with `image` (File, max `MAX_IMAGE_BYTES`, type `image/*`) and optional `text` -> kind `image`; `text` is stored in `body`. Any other content type -> 415.
3. `content_hash`: text = sha256 of `app|title|body` lower-cased with whitespace collapsed; image = sha256 of the bytes.
4. If `findRecentMessageByHash` finds a message in the last `DUPLICATE_WINDOW_MIN` minutes: insert the row with status `duplicate` and return `202 { ok: true, id, status: "duplicate" }`. Do not store the image again.
5. Else: for an image call `putImage`; insert the row with status `pending`; save `app_url` (the request origin) with `setSetting`; `ctx.waitUntil(processMessage(env, id))`; return `202 { ok: true, id, status: "pending" }`.

### `src/images.ts` (agent A)

```ts
export async function putImage(env: Env, messageId: string, bytes: ArrayBuffer, contentType: string): Promise<string>; // returns key "img/<messageId>", sets expirationTtl from config, stores contentType in KV metadata
export async function getImage(env: Env, key: string): Promise<{ bytes: ArrayBuffer; contentType: string } | null>;
export async function imageUrl(env: Env, appUrl: string, messageId: string): Promise<string>; // <appUrl>/img/<messageId>?sig=<hmacHex(env.INGEST_KEY, "img:" + messageId)>
export async function handleImageGet(request: Request, env: Env, messageId: string): Promise<Response>; // 403 on bad sig (timing-safe), 404 when gone, else the bytes with Cache-Control: private, max-age=3600
```

### `src/status.ts` (agent A)

- `handleHealth(env)`: run `SELECT 1` on D1. Return `200 { ok: true, version }`, or `503 { ok: false }` when D1 fails. It must work with random secret values and before any data exists. It returns no user data.
- `handleStatus(request, env)`: Bearer `MCP_KEY` or 401. Returns `{ ok: true, version, health: Health, channels: { sheets: boolean, notion: boolean, telegram: boolean } }`, using `buildHealth` from `report.ts` and `activeChannels` from `sync/index.ts`.
- `version` comes from `package.json` through one exported constant in `src/env.ts` (`VERSION`).

### `src/parse.ts` (agent B)

`export async function parseMessage(env: Env, msg: MessageRow): Promise<ParseResult>`

- One `env.AI.run(config.parseModel, ...)` call per attempt. For `kind = 'image'`, load the bytes with `getImage` and send them to the same model as an image input together with `msg.body` when present. Read the current Workers AI docs for the exact input and output shape of the default model (text messages, image input, `response_format` or `guided_json` support, where the text is in the response). Support the response shapes you find; do not assume one.
- Prompt: system text that explains the task, the fixed JSON schema, the category list, the rule "return `{"is_transaction": false}` for OTP codes, promotions, login alerts and anything that is not a money movement", and the rule "amount is a positive integer in VND; direction says in or out". Give the receive time (local, with timezone) so the model can fill a missing year or date. Ask for `occurred_at` as local time `YYYY-MM-DDTHH:mm:ss` or null. Include two short Vietnamese examples (one with diacritics, one without) that you write yourself with invented names and account numbers.
- Extract the first JSON object from the model text, validate with `zod`, then normalize: amount = absolute integer; bank upper-case, max 20 chars; category not in the list -> `Other`; `occurred_at` through `localToUtcIso` with fallback to `msg.received_at`; a time more than 1 day in the future or more than 30 days in the past -> fall back to `msg.received_at`; confidence clamped to 0..1 (missing -> 0.5); empty strings -> null.
- When the JSON is missing or not valid: retry once, adding the validation error to the prompt. Then return `{ kind: 'error' }`. A thrown `env.AI.run` error also returns `{ kind: 'error' }` with a short message, never the prompt.

### `src/pipeline.ts` (agent B)

`export async function processMessage(env: Env, messageId: string): Promise<void>` It never throws.

1. Load the message. Continue only when status is `pending` or `failed` and `attempts < MAX_PARSE_ATTEMPTS`.
2. `parseMessage`. Always store `attempts + 1` and `model`.
3. `not_transaction` -> status `ignored`. `error` -> status `failed` with `error`.
4. `transaction`: look for a merge candidate with `findMergeCandidate`: same direction, same amount, `occurred_at` within `MERGE_WINDOW_MIN` minutes, and `source_kind` different from this message's kind (a screenshot merges only into a text transaction, and a text message only into a screenshot transaction). Found -> if this message has an image and the transaction has none, `setTransactionImage`; set the message to `parsed` with `transaction_id`; stop (no new row, no sync).
5. Not found -> `insertTransaction` (`needs_review = confidence < REVIEW_CONFIDENCE`, `image_key` from the message, `source_kind` = message kind), set the message to `parsed` with `transaction_id`, then `syncTransaction(env, tx.id)`.

### `src/sync/*` (agent C)

```ts
// index.ts
export function activeChannels(env: Env): Channel[];  // sheets needs SHEETS_WEBHOOK_URL + SHEETS_SECRET; notion needs NOTION_TOKEN + NOTION_PAGE_ID
export async function buildPayload(env: Env, tx: TransactionRow): Promise<SyncPayload>; // image link needs settings.app_url; null when either is missing
export async function syncTransaction(env: Env, transactionId: string): Promise<void>;  // upsert a sync row per active channel, then push each; never throws
export async function retrySync(env: Env, limit: number): Promise<{ done: number; failed: number }>; // insertMissingSyncRows per active channel, then push listSyncToRetry; never throws
// sheets.ts
export async function pushToSheets(env: Env, p: SyncPayload): Promise<PushResult>;
// notion.ts
export async function pushToNotion(env: Env, p: SyncPayload, attempt: number): Promise<PushResult>;
```

- After each push: `markSync` with `attempts + 1`; `done` on success; on failure `pending`, or `failed` when attempts reach `MAX_SYNC_ATTEMPTS`. `last_error` is a short string without secrets.
- Sheets: `POST` JSON `{ secret, ...payload }` to `SHEETS_WEBHOOK_URL`. Apps Script answers with a 302 to `script.googleusercontent.com`; the redirected request must be a `GET`. Use `redirect: 'manual'` and follow one `Location` with `GET` yourself, so the behaviour does not depend on the runtime. The web app returns HTTP 200 for every case: success only when the body is JSON with `ok: true` (`duplicate: true` also counts as success).
- `integrations/sheets.gs`: `doPost` that checks the secret, takes a script lock, writes the header row on an empty sheet (`id, time, bank, direction, amount, balance, counterparty, memo, category, image`), skips an `id` that is already in column A, appends one row, and returns JSON. Text values that start with `=`, `+`, `-` or `@` get a leading apostrophe so they are not read as formulas. `image` is written as a plain link, not `=IMAGE()`.
- Notion: API base `https://api.notion.com/v1`, header `Notion-Version: 2026-12-01`. Data source ID from `settings.notion_data_source_id`. When missing: `POST /databases` with `parent: { type: "page_id", page_id }`, title `tienbay`, and `initial_data_source.properties` for: `Memo` (title), `ID` (rich_text), `Time` (date), `Bank` (select), `Direction` (select), `Amount` (number), `Balance` (number), `Counterparty` (rich_text), `Category` (select), `Image` (url). Read the data source ID from `data_sources[0].id` of the response, else from `GET /databases/{id}`; store it. Then `POST /pages` with `parent: { type: "data_source_id", data_source_id }`. Title = memo, else counterparty, else `<bank> <direction>`. Cut every text value to 2000 characters; select names must not contain commas. When `attempt > 0`, first `POST /data_sources/{id}/query` with a `rich_text equals` filter on `ID`; a hit means done, with that page ID as `remoteId`. On 404 for the stored data source (user deleted the database), clear the setting and report the error. On 429 return an error (the cron retries later). Check these request shapes against the current Notion API reference before you write them.

### `src/telegram.ts`, `src/report.ts`, `src/cron.ts` (agent D)

```ts
// telegram.ts
export function telegramOn(env: Env): boolean;
export async function sendTelegram(env: Env, html: string): Promise<boolean>; // POST https://api.telegram.org/bot<token>/sendMessage, parse_mode HTML, cut to 4096 chars; false when off or when Telegram answers not ok; never throws
export function escapeHtml(s: string): string; // & < >
// report.ts
export async function buildHealth(env: Env, localDate?: string): Promise<Health>; // default: today in config.timezone
export async function buildDailyReport(env: Env, localDate: string): Promise<string>; // HTML text
// cron.ts
export async function handleScheduled(env: Env, scheduledTimeMs: number): Promise<void>; // never throws
```

Daily report (plain text lines, amounts with `.` as the thousands separator, user text escaped):

```text
<b>tienbay 24/12</b>
Out 1.250.000 (7)   In 15.000.000 (1)
Top: Food 450.000, Transport 300.000, Shopping 500.000
Largest: 500.000 SHOPEE, 250.000 NGUYEN A
Health: 9 received, 8 parsed, 1 ignored, 0 failed. Sync backlog 0. Last message 20:14.
```

`Top` = up to 3 categories of `out` by total. `Largest` = up to 3 `out` transactions, label = counterparty, else memo cut to 20 chars, else bank. A day with no transaction still sends the header line, "No transactions.", and the health line. Add "Needs review: N" when N > 0.

`handleScheduled`, in this order, each step in its own try/catch:

1. For up to `MAX_PARSE_PER_RUN` rows of `listMessagesToRetry`: `processMessage`.
2. `retrySync(env, MAX_SYNC_PER_RUN)`.
3. Alerts, only when Telegram is on: when `failed_total > 0` and `last_alert_date_parse` is not today (local) -> send "N message(s) could not be parsed. Last error: ..." and set the date. Same for `sync_failed > 0` with `last_alert_date_sync`.
4. Daily report, only when Telegram is on: when the local hour is `>= reportHour` and `last_report_date` is not today -> send `buildDailyReport` for today; set the date only when the send succeeded.

Keep the SQL to a few aggregate queries: a cron run has 10 ms of CPU time.

### `src/mcp.ts` (agent E)

`export async function handleMcp(request: Request, env: Env, ctx: ExecutionContext): Promise<Response>`

- `bearerOk(request, env.MCP_KEY)` first, else `401` with `WWW-Authenticate: Bearer`.
- Stateless Streamable HTTP with `createMcpHandler` from the `agents` package (no Durable Object). Read the installed package types and the current Cloudflare guide for the exact API; do not use the deprecated `McpAgent`.
- Server name `tienbay`, version `VERSION`. Tools, all read-only, each returns one text content item with JSON:

| Tool | Input (zod) | Result |
| --- | --- | --- |
| `list_transactions` | `from?`, `to?` (local dates `YYYY-MM-DD`, inclusive), `category?`, `direction?`, `bank?`, `limit?` (1..200, default 50) | rows, times as local ISO |
| `summarize` | `from`, `to` (local dates), `group_by` (`day`, `category`, `bank`) | per group: total in, total out, count; plus grand totals |
| `search_transactions` | `query`, `limit?` | rows where memo or counterparty matches |
| `get_transaction` | `id` | the row plus the raw message (`app`, `title`, `body`) and an `image` link when present |
| `get_health` | none | `Health` |

- Local dates convert to UTC ranges with `dayBoundsUtc`. Rows never include `image_key`; they include `image` (signed link) or null.

### Docs and packaging (agent F)

- `README.md`: what it is (one example in, one row out), the flow diagram (Mermaid), a Deploy to Cloudflare button for `https://github.com/quocnguyenx43/tienbay`, setup of each channel (Google Sheets, Notion, Telegram) as numbered steps, the iPhone Shortcuts link to `shortcuts/README.md`, how to connect an MCP client, the configuration table, the free-plan limits, privacy ("everything stays in your Cloudflare account; the app calls only Workers AI and the channels you turn on; no analytics"), local development with `make`, a "References" section that links and credits https://github.com/khoa95hg/ios-bank-noti-api (the iPhone Shortcut to Cloudflare Worker and D1 pattern this app starts from) and https://github.com/fire-la/firela-bot (personal finance capture on Cloudflare Workers), and a "Status" note that it is new and that the iOS notification trigger is not reliable on every bank app. Plain simple English, short sentences, no emojis, each paragraph on one line.
- `shortcuts/README.md`: exact steps to build (1) the notification automation that posts `{app, title, body}` as JSON with the `Authorization` header, one per bank app, and (2) the share-sheet Shortcut that resizes the image to 1280 px, converts to JPEG and posts a multipart form with `image` and optional `text`. Include a `curl` test for each.
- `appflare/appflare.jsonc`: follow the schema at `https://appflare.github.io/catalog/schema/v1.json` and the docs in `appflare/appflare` (`apps/docs/content/docs/catalog/`); read them, do not guess field names. `plan: "free"`, `requires: ["workers-ai"]`, `install.health.path: "/health"`, `INGEST_KEY` and `MCP_KEY` with `"generate": "password"`, the six integration secrets with `"optional": true` and a help text each, `vars` for the five settings, `categories` including `finance`, and a `postInstall` markdown note that uses `{{appUrl}}`. `source.ref` is `v0.1.0`; leave `source.sha` as a clearly marked placeholder, because the commit does not exist yet. Add a short `appflare/README.md` that says how to submit and that the catalog needs 50 GitHub stars.
- `.dev.vars.example` with every secret name and a one-line comment each; `LICENSE` (MIT, holder "tienbay contributors").

## 7. Ownership

| Task | Files |
| --- | --- |
| Scaffold | everything in section 2 that is not listed below, plus stub versions of all files below |
| A | `src/ingest.ts`, `src/images.ts`, `src/status.ts`, `test/ingest.test.ts`, `test/images.test.ts`, `test/status.test.ts` |
| B | `src/parse.ts`, `src/pipeline.ts`, `test/parse.test.ts`, `test/pipeline.test.ts` |
| C | `src/sync/*`, `integrations/sheets.gs`, `test/sync.test.ts`, `test/sheets.test.ts`, `test/notion.test.ts` |
| D | `src/telegram.ts`, `src/report.ts`, `src/cron.ts`, `test/telegram.test.ts`, `test/report.test.ts`, `test/cron.test.ts` |
| E | `src/mcp.ts`, `test/mcp.test.ts` |
| F | `README.md`, `shortcuts/README.md`, `appflare/*`, `.dev.vars.example`, `LICENSE` |

A stub keeps the exact exported signatures of section 6 and throws `new Error('not implemented')` (or returns a neutral value where a caller in another task needs one to typecheck).
