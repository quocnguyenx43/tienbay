# tienbay UI

Status: draft, not built. Decisions by Quoc on 2026-12-26.

## Goal

Open one page on the phone and know where the money went this month. Fix a wrong row in two taps.

| Decision | Choice |
| --- | --- |
| First screen | This month's spending |
| Editing | Fix and delete rows |
| Sign-in | Cloudflare Access |
| Look | Bank slip, same style as `/setup`, phone first |
| Language | Vietnamese and English, with a switch |

Not in version 1: budgets, charts over many months, adding a row by hand, bulk editing, more than one person's data.

## Screens

| Screen | Path | Job |
| --- | --- | --- |
| Month | `/app?month=2026-12` | Total out, total in, spending by category, latest rows |
| All rows | `/app/transactions` | Search by text; filter by month, category, bank, direction |
| Row | `/app/transactions/<id>` | See the original message or screenshot; fix, confirm or delete |
| To check | `/app/check` | Rows marked for review, and messages that failed |

```text
+--------------------------------+
| tienbay              VI | EN   |
| <  December 2026  >            |
|                                |
| Spent                          |
| 4.250.000 d                    |  <- the one big thing on the screen
| In 15.000.000 d                |
| - - - - - - - - - - - - - - -  |
| Food          1.850.000  ##### |  tap: rows of this category
| Bills         1.200.000  ###   |
| Shopping        900.000  ##    |
| - - - - - - - - - - - - - - -  |
| 3 rows to check                |  hidden when there are none
| - - - - - - - - - - - - - - -  |
| 26/12  Highlands       -45.000 |  tap: the row
| 26/12  Salary      +15.000.000 |
|  Month      All      To check  |
+--------------------------------+
```

All numbers in this drawing are invented.

## Row: Fix, Confirm, Delete

- The original text or the screenshot is next to the form, so the user can compare them.
- Editable: amount, direction, date and time, bank, counterparty, memo, category. The original message is never changed.
- Confirm sets `needs_review` to 0. Saving a fix does the same.
- Delete asks once, then removes the transaction, its sync state, its messages and its screenshot. It cannot be undone, and the question says so.
- A row that is already in Google Sheets or Notion is not changed there. The screen says so after a fix or a delete. A row that is still waiting is sent with the new values.

## Sign-In

Access protects only `/app`. The iPhone, AI agents and image links must work without it.

```mermaid
flowchart LR
  B[Browser: /app and below] --> A{Cloudflare Access}
  A -->|signed in| W[Worker]
  A -->|not signed in| L[Login page]
  P[iPhone: /ingest] -->|INGEST_KEY| W
  M[AI agent: /mcp] -->|MCP_KEY| W
  I[/img, /setup, /health/] --> W
```

- Protect the path `app` on the hostname with a self-hosted Access application. Do not use "Protect this Worker": it covers every path and stops the iPhone.
- The policy allows only the owner's email. The option "Cloudflare account" lets in every member of that account.
- The Worker checks `ctx.access` on every `/app` request. Without it, the answer is 403 with setup steps and no data. A user who forgets Access sees nothing instead of showing everything.
- Every change is a POST. The Worker refuses it when `Origin` is not its own address.
- Appflare protects a whole app, so the manifest lists the public paths in `access.bypass`: `/ingest`, `/mcp`, `/img/*`, `/setup`, `/health`, `/status`.

## How It Is Built

- HTML from the Worker with normal links and forms, like `src/setup.ts`. No framework and no build step. JavaScript only where a form cannot do the job.
- No Static Assets: with them, Cloudflare does not pass `ctx.access` to the Worker ([docs](https://developers.cloudflare.com/workers/configuration/cloudflare-access/#ctxaccess-limitations)).
- All memo, counterparty and message text comes from strangers. Escape it, and keep the strict Content Security Policy of `/setup`.
- Months and days use `TIMEZONE`. Totals come from SQL, not from adding rows in code.
- Migration `0002`: add the nullable column `edited_at` to `transactions`. It only adds, so the old code keeps working.
- Local sign-in: `access.dev` in both config files.

| File | Content |
| --- | --- |
| `src/ui/index.ts` | Routes under `/app`, the Access check, the `Origin` check |
| `src/ui/pages.ts` | The four screens |
| `src/ui/text.ts` | Vietnamese and English text |
| `src/db.ts` | Month totals, update, delete |

## Look

- Paper background, dark ink, dashed lines like a bank slip, one green accent. Reuse the colors of `/setup`, light and dark.
- Amounts are the largest text and line up on the right. `-` and `+` show the direction, not color alone.
- Dials: ENERGY 1 / RHYTHM 2 / MOTION 1. No icons for decoration, no cards, no animation.
- Language: from the browser first, then the switch, saved in a cookie. Categories are stored in English and shown translated.
- Empty month: "Nothing yet in December", with a link to `/setup`. Failed message: the reason, and when the app tries again.

## Done When

1. `/app` without Access shows no data, tested on the live app.
2. `/ingest`, `/mcp` and image links work while Access is on.
3. The month total equals the MCP tool `summarize` for the same dates.
4. A fix, a confirm and a delete work, and the totals follow.
5. A memo that contains HTML shows as text.
6. A POST from another site is refused.
7. The screens work at 320 px, in light and dark, in both languages, and with only the keyboard.

## Order of Work

1. Access check, Month and All rows (read only). Useful alone.
2. Row screen with fix, confirm and delete, and migration `0002`.
3. To check screen.
4. README, `docs/reference.md`, the Access setup guide, and the Appflare manifest.

## Open Questions

| Question | Suggestion |
| --- | --- |
| Does the category Transfer count as spending? Moving money between your own accounts would raise the total | Show it on its own line, outside the total |
| Mark every screenshot row for review? A blurry one saved a wrong amount with no warning in a test | Yes |
| Does `ctx.access` work when Access protects only a path on `workers.dev`? The docs do not say it directly | Test this first, before any screen |
