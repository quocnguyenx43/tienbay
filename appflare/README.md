# tienbay

[tienbay](https://github.com/quocnguyenx43/tienbay) by Quoc Nguyen turns the bank and
wallet notifications on your iPhone into a transaction table that you own. An iPhone
Shortcut sends each notification, or a screenshot, to your app. Workers AI reads the
amount, the bank, the balance and the category, and the app stores one row for each
transaction. It reads Vietnamese bank messages, with amounts in VND. Licensed MIT.

Your bank sends this:

> TK 0001xxxx9 -250,000VND luc 12:31 24/12. SD 4,120,000VND. ND: NGUYEN VAN A chuyen tien an trua

You get this:

| Time | Direction | Amount | Balance | Counterparty | Memo | Category |
| --- | --- | --- | --- | --- | --- | --- |
| 2026-12-24 12:31 | out | 250000 | 4120000 | NGUYEN VAN A | chuyen tien an trua | Food |

## Before you install

- **An iPhone with the Shortcuts app.** Reading notifications automatically needs iOS 27
  or later. On an older version, share screenshots instead.
- **A place to keep two keys.** The install creates an ingest key for your iPhone and an
  MCP key for your AI agent. Copy both into a password manager.
- **Optional accounts.** Google Sheets, Notion and Telegram are each off until you fill
  in both of their fields. You can add them later in the app's settings.

## After the install

1. **Connect your iPhone.** Follow the
   [Shortcuts guide](https://github.com/quocnguyenx43/tienbay/blob/main/shortcuts/README.md).
   Make one automation for each bank app, and one shortcut for screenshots.
2. **Send a first transaction.** Share a screenshot of a bank message with the shortcut.
3. **See your transactions** in one of these places. tienbay has no web page of its own.

| Where | What you get | What you need |
| --- | --- | --- |
| Google Sheets | A new row for each transaction | [An Apps Script in your sheet](https://github.com/quocnguyenx43/tienbay/blob/main/docs/channels.md#google-sheets) |
| Notion | A database that tienbay creates for you | [A Notion connection and a page](https://github.com/quocnguyenx43/tienbay/blob/main/docs/channels.md#notion) |
| Telegram | A daily report, and an alert when something fails | [A bot and your chat ID](https://github.com/quocnguyenx43/tienbay/blob/main/docs/channels.md#telegram) |
| AI agent | Answers to questions such as "How much did I spend on food this week?" | [The MCP key](https://github.com/quocnguyenx43/tienbay/blob/main/docs/ai-agents.md) |

## Notes

- **Check your rows.** The AI can make mistakes, and its accuracy on Vietnamese bank
  messages is not measured yet. Use clear screenshots: an amount read from a blurry one
  can be wrong without a warning. Compare the rows with your bank statement.
- **Missed notifications.** iOS does not pass on every notification from every bank app.
  Send a screenshot for a transaction that is missing.
- **OTP codes and promotions.** They are not added as transactions, but the text of every
  message you send is kept in your database.
- **Privacy.** Messages and screenshots stay in your Cloudflare account. Only the services
  you turn on receive data. Anyone who has a screenshot's link can open it until the
  screenshot expires, after 90 days by default.
- **Keys.** The ingest key can add messages but cannot read your transactions. The MCP key
  can read them all, so give it only to an agent you trust.
- **Cost.** It is made for one person on the Workers free plan, and uses one of the
  account's five cron triggers. When the daily Workers AI allowance runs out, or Workers
  AI is busy, a message can fail; the app tries it again each hour, three times in total.
