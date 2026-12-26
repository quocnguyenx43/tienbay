# Google Sheets, Notion and Telegram

A channel is on only when both of its secrets are set. If you deploy with `make deploy`, fill them in `.dev.vars.production` and deploy again. Otherwise open the Cloudflare dashboard, then Workers & Pages, your Worker, Settings, Variables and Secrets.

Both sheet and Notion channels get these columns: `id`, `time`, `bank`, `direction`, `amount`, `balance`, `counterparty`, `memo`, `category`, `image`. The raw message text is not sent. A failed send is retried each hour, up to 5 attempts.

## Google Sheets

1. Open your sheet, then Extensions, then Apps Script.
2. Paste the content of [integrations/sheets.gs](../integrations/sheets.gs).
3. Change `const SECRET = 'CHANGE_ME';` to a long random text. The script refuses every request until you do.
4. Deploy it as a web app with "Execute as: Me" and "Who has access: Anyone". The secret protects it.
5. Copy the web app URL that ends in `/exec`.
6. Set `SHEETS_WEBHOOK_URL` to that URL and `SHEETS_SECRET` to the same value as `SECRET` in the script.

If you change the script later, edit the deployment and choose "New version". Without that, the URL keeps running the old code.

## Notion

1. Create an internal connection in Notion and copy its token.
2. Open one page and add the connection to it.
3. Copy the ID of that page. It is the 32-character code at the end of the page link.
4. Set `NOTION_TOKEN` and `NOTION_PAGE_ID`.

At the first sync, tienbay creates a database named "tienbay" under that page.

## Telegram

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
