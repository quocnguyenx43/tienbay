# tienbay: Spec

tienbay turns the bank and wallet notifications on your iPhone into a transaction table that you own. It runs in your own Cloudflare account, on the Workers Free plan, and it sends each transaction to the channels you turn on.

| Field | Value |
| --- | --- |
| Status | Spec, not built |
| Users | One person per install |
| Target | Workers Free plan, installable from Appflare and from a Deploy to Cloudflare button |
| Facts checked | 2026-12-24, against the Cloudflare, Notion, Google, Apple and Telegram docs |

## 1. The App by Example

Your bank app shows this notification:

```text
TK 1903xxxx8 -250,000VND luc 12:31 24/12. SD 4,120,000VND. ND: NGUYEN A chuyen tien an trua
```

tienbay stores this row, then sends it to Notion and Google Sheets:

```json
{"bank": "TCB", "direction": "out", "amount": 250000, "balance": 4120000, "occurred_at": "2026-12-24T12:31:00+07:00", "counterparty": "NGUYEN A", "memo": "chuyen tien an trua", "category": "Food"}
```

At 21:00 you get one Telegram message with the totals of the day and the health of the pipeline. Your AI agent reads the same data through an MCP endpoint.

## 2. Flow

```mermaid
flowchart LR
  A[iPhone Shortcut: notification text] --> I[POST /ingest]
  B[iPhone Shortcut: screenshot] --> I
  I --> M[(messages: raw, stored first)]
  M --> P[Parse and classify: one Workers AI call]
  P --> T[(transactions)]
  T --> N[Notion]
  T --> G[Google Sheets]
  T --> C[MCP endpoint for AI agents]
  H[Hourly cron] --> R[Retry failed parse and sync]
  H --> D[Daily Telegram report and health alert]
```

The Worker answers the Shortcut at once. Parse and sync run after the response, inside `ctx.waitUntil`, which allows 30 seconds. The hourly cron finishes anything that did not complete.

## 3. Scope

| In v1 | Later |
| --- | --- |
| iPhone input: notification text, screenshot | Android, bank email, SePay webhook |
| Raw message store | Calendar and photo web page |
| AI parse to a fixed schema, AI category | Match transfers between your own accounts |
| D1 storage | Budget alerts |
| Sync to Google Sheets and Notion | Recurring payment detection |
| MCP server, read-only | Per-bank regex as a fast path |
| Daily Telegram report, health check | Web UI for settings and review |

## 4. Input

One endpoint, `POST /ingest`, with header `Authorization: Bearer <INGEST_KEY>`.

| Source | iPhone setup | Request |
| --- | --- | --- |
| Notification text | Personal automation "When I receive a notification from" each bank or wallet app (iOS 27 or later) | JSON: `{"app", "title", "body"}` |
| Screenshot | Share-sheet Shortcut: resize to 1280 px, convert to JPEG, send. Optional automation "When a screenshot is saved" with a confirm prompt | Multipart form: `image`, optional `text` |

Rules:

- Every request becomes one row in `messages` before any other work. A parse error never loses a message.
- A message with the same text hash as one received in the last 10 minutes is marked `duplicate`.
- A screenshot that matches an existing transaction (same direction, same amount, time within 10 minutes) attaches its image to that transaction. It does not create a second row.
- A notification-triggered Shortcut cannot capture the bank app screen. The screenshot is a separate action by the user.

Two Shortcuts ship as iCloud links. Each asks for the Worker URL and the key at import.

## 5. Parse and Classify

One Workers AI call per message returns the fixed schema and the category. The same vision model reads text and screenshots.

| Item | Value |
| --- | --- |
| Model | `PARSE_MODEL`, default `@cf/google/gemma-4-26b-a4b-it` |
| Cost | About 7 Neurons per text message. 30 messages a day use about 5% of the free 10,000 Neurons a day |
| Output check | Validate against the schema in code. On failure, retry once. Then set status `failed` |
| Not a transaction | The model returns `is_transaction: false` (OTP, promotion, login alert). Status `ignored` |
| Category list | `CATEGORIES`, default: Food, Transport, Shopping, Bills, Health, Entertainment, Transfer, Income, Other |

Fixed output schema:

| Field | Type | Note |
| --- | --- | --- |
| `is_transaction` | boolean | |
| `bank` | string | Short code: TCB, VCB, MB, ACB, MOMO, ZALOPAY |
| `account_tail` | string or null | Last digits shown in the message |
| `direction` | `in` or `out` | |
| `amount` | integer | VND, always positive |
| `balance` | integer or null | |
| `occurred_at` | ISO 8601 | Falls back to the receive time |
| `counterparty` | string or null | |
| `memo` | string or null | |
| `category` | one value of `CATEGORIES` | |
| `confidence` | number, 0 to 1 | Below 0.6 sets `needs_review` |

The model ID is a setting, not code: Cloudflare retired 24 models on 2026-11-20.

## 6. Storage

All data stays in the user's Cloudflare account.

| Store | Binding | Content |
| --- | --- | --- |
| D1 | `DB` | `messages`, `transactions`, `sync_state`, `settings` |
| KV | `IMAGES` | Screenshots, key `img/<message_id>`, expire after `IMAGE_RETENTION_DAYS` (default 90) |

KV is used for images because R2 needs a billing checkout, also for its free tier.

| Table | Columns |
| --- | --- |
| `messages` | `id`, `received_at`, `kind` (text, image), `app`, `title`, `body`, `image_key`, `text_hash`, `status` (pending, parsed, ignored, duplicate, failed), `attempts`, `error`, `model` |
| `transactions` | `id`, `message_id`, the schema fields of section 5, `needs_review`, `image_key`, `created_at` |
| `sync_state` | `transaction_id`, `channel` (notion, sheets), `status` (pending, done, failed), `attempts`, `remote_id`, `last_error`, `updated_at` |
| `settings` | `key`, `value`. Holds values the app finds at run time, for example the Notion data source ID |

Migrations live in the standard wrangler `migrations/` folder and only add; they never change a shipped column.

## 7. Sync Channels

A channel is on when its secrets are set. No secret, no call. Each new transaction gets one `sync_state` row per active channel. A failed push is retried by the hourly cron, up to 5 attempts.

Columns sent to both channels: `id`, `time`, `bank`, `direction`, `amount`, `balance`, `counterparty`, `memo`, `category`, `image` (a link). The raw message text is not sent.

### Google Sheets

| Item | Value |
| --- | --- |
| Method | A Google Apps Script web app bound to the sheet. The Worker sends one JSON `POST` per transaction |
| User steps (about 3 minutes) | 1. Open the sheet, then Extensions, then Apps Script. 2. Paste `integrations/sheets.gs` and set the secret. 3. Deploy as a web app, access "Anyone". 4. Copy the `/exec` URL |
| Secrets | `SHEETS_WEBHOOK_URL`, `SHEETS_SECRET` |
| Script behaviour | Checks the secret, writes the header row on an empty sheet, skips an `id` that is already present, appends one row |
| Success check | The web app always returns HTTP 200. The Worker reads `ok` in the JSON body |

### Notion

| Item | Value |
| --- | --- |
| Method | Notion API, `POST /v1/pages`, header `Notion-Version: 2026-12-01` |
| User steps | 1. Create an internal connection and copy its token. 2. Add the connection to one page. 3. Give the page ID |
| Secrets | `NOTION_TOKEN`, `NOTION_PAGE_ID` |
| First sync | The app creates a database named "tienbay" under that page, with the right columns, and stores its data source ID in `settings` |
| Duplicate guard | The app stores the returned page ID in `sync_state.remote_id`. Before a retry, it queries the data source for the `id` |
| Limits | 180 requests a minute; 2,000 characters per text value |

### Image Links

The `image` column holds `<app URL>/img/<message_id>?sig=<HMAC>`. The signature is made with a server key, so the link opens only for a person who has it, and it does not show the ingest key.

## 8. MCP Server

| Item | Value |
| --- | --- |
| Endpoint | `/mcp`, Streamable HTTP, built with `createMcpHandler` from the `agents` package. No Durable Object |
| Auth | `Authorization: Bearer <MCP_KEY>`. This key is different from `INGEST_KEY`, so the phone key cannot read data |
| Access | Read-only in v1 |

| Tool | Input | Output |
| --- | --- | --- |
| `list_transactions` | `from`, `to`, `category`, `direction`, `bank`, `limit` | Rows |
| `summarize` | `from`, `to`, `group_by` (day, category, bank) | Totals in and out, count |
| `search_transactions` | `query` | Rows that match memo or counterparty |
| `get_transaction` | `id` | One row with its raw message |
| `get_health` | none | The health block of section 9 |

## 9. Health and Daily Report

One cron expression, `0 * * * *`. The free plan allows 5 Cron Triggers per account and Appflare uses one.

| Each hour | Detail |
| --- | --- |
| Retry | Messages with status `pending` or `failed` (up to 3 attempts), and `sync_state` rows that are not `done` |
| Alert | One Telegram message when a new failure appears, at most once a day per failure type |
| Report | When the local hour equals `REPORT_HOUR`, send the daily report |

Daily report, sent with Telegram `sendMessage` in HTML parse mode:

```text
tienbay 24/12
Out 1.250.000 (7)   In 15.000.000 (1)
Top: Food 450.000, Transport 300.000, Shopping 500.000
Largest: 500.000 SHOPEE, 250.000 NGUYEN A
Health: 9 received, 8 parsed, 1 ignored, 0 failed. Sync backlog 0. Last message 20:14.
```

Endpoints:

| Path | Auth | Use |
| --- | --- | --- |
| `GET /health` | None | Returns `{"ok": true, "version"}` and checks D1. Returns no user data. Appflare calls it after install, with random secrets |
| `GET /status` | `MCP_KEY` | Counts by status, sync backlog, last message time, last error |

The report must stay light: a cron run has 10 ms of CPU time on the free plan. It runs a few SQL sums and one `fetch`.

## 10. Configuration

| Name | Kind | Required | Default |
| --- | --- | --- | --- |
| `INGEST_KEY` | Secret, generated at install | Yes | |
| `MCP_KEY` | Secret, generated at install | Yes | |
| `SHEETS_WEBHOOK_URL`, `SHEETS_SECRET` | Secret | No | Channel off |
| `NOTION_TOKEN`, `NOTION_PAGE_ID` | Secret | No | Channel off |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Secret | No | Report off |
| `TIMEZONE` | Var | No | `Asia/Ho_Chi_Minh` |
| `REPORT_HOUR` | Var | No | `21` |
| `PARSE_MODEL` | Var | No | `@cf/google/gemma-4-26b-a4b-it` |
| `CATEGORIES` | Var | No | The list in section 5 |
| `IMAGE_RETENTION_DAYS` | Var | No | `90` |

The app works with only the two generated keys. Each integration is added later, without a code change.

## 11. Packaging

| Target | What the repo needs |
| --- | --- |
| Both | Public repo, TypeScript, `wrangler.jsonc` that declares `DB`, `IMAGES`, the `AI` binding and the cron, a lockfile, semver tags |
| Deploy to Cloudflare button | `.dev.vars.example` that lists the secrets; a deploy script that runs `wrangler deploy` and then applies D1 migrations, because the button does not apply them and the database does not exist before the first deploy |
| Appflare | One file in the catalog repo, `apps/tienbay/appflare.jsonc`: `plan: "free"`, `requires: ["workers-ai"]`, `install.health.path: "/health"`, generated secrets with `"generate": "password"`, integration secrets with `"optional": true`, and a `postInstall` note with the Shortcut links and `{{appUrl}}/mcp` |

Appflare closes a submission when the app repo has fewer than 50 GitHub stars. Until then, tienbay ships through the Deploy to Cloudflare button, and can be added to Appflare as a personal catalog.

## 12. Limits of the Free Plan

| Limit | Value | Effect on tienbay |
| --- | --- | --- |
| Work after the response | 30 seconds | Parse and both syncs must fit; the cron completes the rest |
| CPU time | 10 ms per request and per cron run | No heavy work in code; network wait does not count |
| Workers AI | 10,000 Neurons a day, then calls fail | Enough for about 1,400 messages a day |
| D1 | 500 MB per database, 100,000 row writes a day | Enough for years of one user |
| KV | 1 GB, 1,000 writes a day, 25 MiB per value | Images are resized on the phone and expire |
| Cron Triggers | 5 per account | One expression only |

## 13. Verify Before Build

| Question | Why it matters | Test |
| --- | --- | --- |
| Does the iOS 27 notification trigger fire for each bank app, also when the phone is locked? | A forum thread reports 7 of 10 fired, and 0 of 20 for bank transfers | 20 real transactions on the owner's phone and banks |
| Does the default model read Vietnamese messages without diacritics, and return valid JSON? | Model quality for Vietnamese is not measured; schema enforcement is not confirmed | 50 real messages, labelled by hand |
| Does a Worker `fetch` follow the Apps Script redirect and get the JSON body? | The web app answers through a 302 | One call from a deployed Worker |
| Does Notion let an internal connection create a database under a shared page, and return the data source ID? | The docs do not state it for this case | One API call |
| How does the user read a generated secret after an Appflare install? | The Shortcut and the MCP client need the keys | Read the Appflare install flow |

## 14. Build Order

1. `/ingest`, `messages`, `/health`, auth. Send real notifications from the phone and collect raw messages.
2. Parse and classify, `transactions`, retry by cron.
3. Google Sheets, then Notion.
4. Telegram report and alerts.
5. MCP server.
6. Screenshot input and image links.
7. Deploy button, Shortcuts as iCloud links, `appflare.jsonc`.
