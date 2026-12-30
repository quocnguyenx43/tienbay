<h1 align="center"><img alt="" src="site/plane.svg" width="36" align="top"> tienbay</h1>

<p align="center">
  <a href="https://quocnguyenx43.github.io/tienbay/"><img alt="Tiền bay is Vietnamese for money flies. A bank notification leaves an iPhone as a paper plane and lands as a row on a receipt." src="site/cover.png" width="820"></a>
</p>

<p align="center">
  Vietnamese for “money flies”. This app writes down where yours went.
</p>

<p align="center">
  <a href="https://github.com/quocnguyenx43/tienbay/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/quocnguyenx43/tienbay/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
</p>

<p align="center">
  <a href="https://quocnguyenx43.github.io/tienbay/">Website</a> ·
  <a href="#deploy">Deploy</a> ·
  <a href="shortcuts/README.md">iPhone setup</a> ·
  <a href="docs/channels.md">Sheets, Notion, Telegram</a> ·
  <a href="docs/ai-agents.md">AI agents</a> ·
  <a href="docs/reference.md">Reference</a>
</p>

Every time you pay for something, your bank pings your phone. tienbay takes that ping, has an AI model read it, and adds a row to a table in your own Cloudflare account. The free plan is enough to run it.

It was made for Vietnamese banks, so it expects their message style and amounts in VND. It skips OTP codes, promotions, and the same message arriving twice within 10 minutes. Paid somewhere that sends no notification? Share a screenshot and it reads that too.

The table is yours to use. Copy it to Google Sheets or Notion, get a daily summary on Telegram, or connect an AI agent and ask how much of this week went on food. The agent can look but can't change anything.

You need iOS 27 for notifications to be picked up automatically. On an older iPhone, screenshots still work.

> [!WARNING]
> The model can get these wrong, and I haven't measured how often. A blurry screenshot can turn into a wrong amount that nothing flags, and iOS doesn't pass on every notification. Check the table against your bank statement now and then.

## Deploy

You need a Cloudflare account and a GitHub or GitLab account.

First, make two keys. Copy them from [the website](https://quocnguyenx43.github.io/tienbay/#deploy), or run this twice and save the results. Use one as your `INGEST_KEY` and the other as your `MCP_KEY`:

```sh
openssl rand -hex 32
```

Then press the button. Paste in the two keys when it asks, and leave the other six fields empty.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/quocnguyenx43/tienbay)

When it's done, open `<your app URL>/setup` and scan the QR code with your iPhone. It opens a ready-made shortcut that asks for your app URL and your `INGEST_KEY`. iOS adds its automation switched off, so check your bank apps and turn it on in Shortcuts. If you'd rather see every step, [build the shortcuts by hand](shortcuts/README.md).

<details>
<summary>Deploy from a terminal instead</summary>

<br>

You need Node.js 22 or newer.

```sh
git clone https://github.com/quocnguyenx43/tienbay && cd tienbay
npm install
npx cf auth login && npx wrangler login
make keys      # writes two random keys to .dev.vars.production
make deploy
```

Save the keys from `.dev.vars.production` in your password manager. Git ignores that file.

</details>

## Your data

Your messages, screenshots and transactions stay in your Cloudflare account, and Workers AI reads them there. Rows leave only for the services you turn on. There are no analytics. The key on your phone can add messages but can't read anything back.

The original text of every message is kept until you delete it, and that includes OTP codes. Screenshots are deleted after 90 days. The [privacy notes](docs/reference.md#privacy) have the rest.

## Buy me a coffee

If tienbay helped you find where your money went, some of it can fly to me. [PayPal](https://www.paypal.com/paypalme/quocnguyenx43) works from anywhere. In Vietnam, scan this with MoMo or any bank app that reads VietQR:

<img alt="MoMo and VietQR code to send a coffee to the author of tienbay" src="docs/images/momo-qr.jpg" width="260">

## More

- [Set up the iPhone Shortcuts](shortcuts/README.md)
- [Turn on Google Sheets, Notion or Telegram](docs/channels.md)
- [Connect an AI agent over MCP](docs/ai-agents.md)
- [Look up endpoints, settings and free plan limits](docs/reference.md)
- [Run it locally or release a version](docs/development.md)

[MIT](LICENSE)
