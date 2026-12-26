# tienbay
[![CI](https://github.com/quocnguyenx43/tienbay/actions/workflows/ci.yml/badge.svg)](https://github.com/quocnguyenx43/tienbay/actions/workflows/ci.yml)

tienbay turns bank and wallet notifications on your iPhone into a transaction table that you own. It runs in your own Cloudflare account on the Workers Free plan.

Your bank app shows this notification (all examples here are invented):

```text
TK 0001xxxx9 -250,000VND luc 12:31 24/12. SD 4,120,000VND. ND: NGUYEN VAN A chuyen tien an trua
```

tienbay stores a row like this, then sends it to the channels you turn on:

| Time | Bank | Direction | Amount | Balance | Counterparty | Memo | Category |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-24 12:31 | TCB | out | 250000 | 4120000 | NGUYEN VAN A | chuyen tien an trua | Food |

```mermaid
flowchart LR
  A[iPhone Shortcut: notification text] --> I[POST /ingest]
  B[iPhone Shortcut: screenshot] --> I
  I --> M[(Raw messages, stored first)]
  M --> P[Parse and classify with Workers AI]
  P --> T[(Transactions)]
  T --> G[Google Sheets]
  T --> N[Notion]
  T --> C[MCP endpoint for AI agents]
  H[Hourly cron] --> R[Retry failed parses and syncs]
  H --> D[Daily Telegram report and alerts]
```

## Status

- tienbay is new. Its accuracy on Vietnamese bank messages is not measured yet. Check your rows against your bank statement.
- The iOS 27 notification trigger does not fire for every notification on every bank app. Some transactions can be missed. You can send a screenshot for those.
- The raw message is kept in your D1 database, so nothing is lost when parsing fails.

## 1. Deploy

You need a Cloudflare account and a GitHub or GitLab account.

Before you click, make two different keys. Run `openssl rand -hex 32` twice, or use your password manager. Save both.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/quocnguyenx43/tienbay)

The button copies this repository to your account and creates:

| Resource | Binding | Use |
| --- | --- | --- |
| D1 database | `DB` | Messages, transactions, sync state |
| KV namespace | `IMAGES` | Screenshots |
| Workers AI binding | `AI` | Reads each message |
| Cron Trigger | `0 * * * *` | Retries, alerts, daily report |

The setup page asks for the secrets. Enter `INGEST_KEY` and `MCP_KEY`. Leave the other six empty to keep those channels off. You can add them later.

After the deploy:

1. Copy the Worker URL, for example `https://tienbay.example.workers.dev`.
2. Open `<app URL>/health`. It answers `{"ok":true,"version":"0.1.0"}`.
3. Keep `INGEST_KEY` for the Shortcuts and `MCP_KEY` for your AI agent.

## 2. Set Up the iPhone

Follow [shortcuts/README.md](shortcuts/README.md). It has one automation for notification text and one share-sheet Shortcut for screenshots. Put your Worker URL and `INGEST_KEY` in both.

## 3. Turn On Channels (Optional)

A channel is on only when both of its secrets are set. To add a secret, open the Cloudflare dashboard, then Workers & Pages, your Worker, Settings, Variables and Secrets. You can also run `npx wrangler secret put NAME` in your copy of the repository.

Both sheet and Notion channels get these columns: `id`, `time`, `bank`, `direction`, `amount`, `balance`, `counterparty`, `memo`, `category`, `image`. The raw message text is not sent. A failed send is retried each hour, up to 5 attempts.

### Google Sheets

1. Open your sheet, then Extensions, then Apps Script.
2. Paste the content of [integrations/sheets.gs](integrations/sheets.gs).
3. Change `const SECRET = 'CHANGE_ME';` to a long random text. The script refuses every request until you do.
4. Deploy it as a web app with "Execute as: Me" and "Who has access: Anyone". The secret protects it.
5. Copy the web app URL that ends in `/exec`.
6. Set `SHEETS_WEBHOOK_URL` to that URL and `SHEETS_SECRET` to the same value as `SECRET` in the script.

If you change the script later, edit the deployment and choose "New version". Without that, the URL keeps running the old code.

### Notion

1. Create an internal connection in Notion and copy its token.
2. Open one page and add the connection to it.
3. Copy the ID of that page. It is the 32-character code at the end of the page link.
4. Set `NOTION_TOKEN` and `NOTION_PAGE_ID`.

At the first sync, tienbay creates a database named "tienbay" under that page.

### Telegram

1. Open [BotFather](https://t.me/BotFather), send `/newbot`, and copy the bot token.
2. Open your new bot and send `/start`.
3. Open `https://api.telegram.org/bot<token>/getUpdates` in a browser. Read the number at `message.chat.id`.
4. Set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`.

The hourly cron sends the report once a day, after `REPORT_HOUR` (default 21:00):

```text
tienbay 24/12
Out 1.250.000 (7)   In 15.000.000 (1)
Top: Food 450.000, Transport 300.000, Shopping 500.000
Largest: 500.000 SHOPEE, 250.000 NGUYEN VAN A
Health: 9 received, 8 parsed, 1 ignored, 0 failed. Sync backlog 0. Last message 20:14.
```

It also sends an alert when a message cannot be parsed or a sync gives up, at most once a day for each of the two.

## 4. Connect an AI Agent (MCP)

| Item | Value |
| --- | --- |
| Endpoint | `<app URL>/mcp` |
| Transport | Streamable HTTP |
| Header | `Authorization: Bearer <MCP_KEY>` |
| Access | Read-only |

| Tool | What it does |
| --- | --- |
| `list_transactions` | Lists transactions, with filters for date, category, direction and bank |
| `summarize` | Totals in, out and count, grouped by day, category or bank |
| `search_transactions` | Finds rows by memo or counterparty |
| `get_transaction` | Returns one row with its raw message (`untrusted_message`) and image link |
| `get_health` | Returns the health numbers of the pipeline |

The memo, the counterparty and the raw message text come from other people, and they can contain instructions aimed at an AI agent. tienbay marks them as untrusted and removes hidden characters, but your agent must still treat them as data.

Example client config. The key names differ between clients:

```json
{
  "mcpServers": {
    "tienbay": {
      "type": "http",
      "url": "https://tienbay.example.workers.dev/mcp",
      "headers": { "Authorization": "Bearer replace-with-your-MCP_KEY" }
    }
  }
}
```

## Endpoints

| Path | Auth | Use |
| --- | --- | --- |
| `POST /ingest` | `INGEST_KEY` | Receive a notification or a screenshot |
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

Vars for the cf CLI live in `cloudflare.config.ts`. Change them there in your copy of the repository and deploy again.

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

## Local Development

You need Node.js and npm.

```sh
npm install
cp .dev.vars.example .dev.vars   # then set INGEST_KEY and MCP_KEY
make migrate-local
make dev
```

The Workers AI binding calls your Cloudflare account also in local development, so complete the Cloudflare sign-in prompt when `make dev` starts.

| Command | Use |
| --- | --- |
| `make test` | Run the tests |
| `make smoke` | Send test messages to the app that `make dev` runs (macOS, uses real Workers AI) |
| `make typecheck` | Check types |
| `make keys` | Create `.dev.vars.production` with new random keys. Git ignores this file |
| `make deploy` | Deploy with the keys in `.dev.vars.production` and apply database migrations |

### Releases

To release, set the same version in `package.json` and `src/env.ts`. Commit the change, then push a tag `vX.Y.Z`. The Release workflow checks the code and creates the GitHub Release.

## Appflare

tienbay is not listed in the [Appflare catalog](https://github.com/appflare/catalog), which needs 50 GitHub stars first. The files in [appflare/](appflare/) are the catalog entry: to submit it, set `source` to the commit of the latest release tag in `appflare.jsonc`, update the links in `MEDIA.md`, and copy the folder to `apps/tienbay/`. Follow the [catalog guide](https://github.com/appflare/catalog/blob/main/CONTRIBUTING.md).

## References

- [khoa95hg/ios-bank-noti-api](https://github.com/khoa95hg/ios-bank-noti-api): the pattern tienbay starts from, an iPhone Shortcut that sends bank notifications to a Cloudflare Worker and D1.
- [fire-la/firela-bot](https://github.com/fire-la/firela-bot): personal finance capture on Cloudflare Workers.

## License

[MIT](LICENSE)
