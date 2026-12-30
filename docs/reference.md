# Reference

## What a Deploy Creates

| Resource | Binding | Use |
| --- | --- | --- |
| D1 database | `DB` | Messages, transactions, sync state |
| KV namespace | `IMAGES` | Screenshots |
| Workers AI binding | `AI` | Reads each message |
| Cron Trigger | `0 * * * *` | Retries, alerts, daily report |

## Endpoints

| Path | Auth | Use |
| --- | --- | --- |
| `POST /ingest` | `INGEST_KEY` | Receive a notification or a screenshot |
| `GET /setup` | None | Page with one QR code that opens it on the iPhone, and a button for each shortcut. Never shows a key |
| `GET /health` | None | Check the app and D1. Returns no user data |
| `GET /status` | `MCP_KEY` | Counts, sync backlog, last error, active channels |
| `/mcp` | `MCP_KEY` | MCP server |
| `GET /img/<message_id>?sig=...` | Signed link | Open a stored screenshot |

`INGEST_KEY` and `MCP_KEY` are sent as `Authorization: Bearer <key>`.

## Configuration

| Name | Kind | Required | Default |
| --- | --- | --- | --- |
| `INGEST_KEY` | Secret | Yes | |
| `MCP_KEY` | Secret | Yes | |
| `SHEETS_WEBHOOK_URL`, `SHEETS_SECRET` | Secret | No | Google Sheets off |
| `NOTION_TOKEN`, `NOTION_PAGE_ID` | Secret | No | Notion off |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Secret | No | Report and alerts off |
| `TIMEZONE` | Var | No | `Asia/Ho_Chi_Minh` |
| `REPORT_HOUR` | Var | No | `21` |
| `PARSE_MODEL` | Var | No | `@cf/google/gemma-4-26b-a4b-it` |
| `CATEGORIES` | Var | No | `Food,Transport,Shopping,Bills,Health,Entertainment,Transfer,Income,Other` |
| `IMAGE_RETENTION_DAYS` | Var | No | `90` |

`make deploy` reads the vars from `cloudflare.config.ts`. The Deploy to Cloudflare button, the tests and CI read them from `wrangler.jsonc`. Change both files, then deploy again.

## Behaviour to Know

- A message with the same text as one received in the last 10 minutes is marked `duplicate`.
- A message that is not a money movement (OTP code, promotion, login alert) is marked `ignored`.
- A failed parse is retried by the hourly cron, up to 3 attempts in total.
- A transaction with low model confidence is marked for review and counted in the daily report.
- The app checks the amount and balance against the bank's part of the notification, not the memo. It marks a row for review when they do not match.
- A notification that has a memo or a completed payment phrase is never ignored silently. It becomes a failed message that you see in the report.

## Free Plan Limits

| Limit | Value | Effect |
| --- | --- | --- |
| Work after the response | 30 seconds | The cron finishes what does not fit |
| CPU time | 10 ms for each request and cron run | The app does little work in code |
| Workers AI | 10,000 Neurons a day | A text message uses about 7 Neurons (estimate) |
| D1 | 500 MB per database, 100,000 row writes a day | Years of use for one person |
| KV | 1 GB, 1,000 writes a day | Screenshots expire |
| Cron Triggers | 5 per account | tienbay uses one |

## Privacy

- Everything stays in your Cloudflare account. The app calls only Workers AI and the channels you turn on. There are no analytics.
- Raw messages can contain account numbers and balances. They stay in your D1 database until you delete them.
- A channel you turn on receives the columns listed above. Telegram receives totals and the names of your largest payments.
- Anyone who has an image link can open that screenshot until it expires. The link does not show `INGEST_KEY`. If you change `INGEST_KEY`, old image links stop working.
- The phone key (`INGEST_KEY`) cannot read data.
