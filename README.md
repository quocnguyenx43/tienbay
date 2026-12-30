<h1 align="center">tienbay</h1>

<p align="center">
  <b>Tiền bay: money flies. This writes down where it went.</b>
</p>

<p align="center">
  Your iPhone's bank notifications become a transaction table<br>
  in your own Cloudflare account, on the free plan.
</p>

<p align="center">
  <a href="https://github.com/quocnguyenx43/tienbay/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/quocnguyenx43/tienbay/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
</p>

<p align="center">
  <a href="#deploy">Deploy</a> ·
  <a href="shortcuts/README.md">iPhone setup</a> ·
  <a href="docs/channels.md">Sheets, Notion, Telegram</a> ·
  <a href="docs/ai-agents.md">AI agents</a> ·
  <a href="docs/reference.md">Reference</a>
</p>

---

Your bank sends this (invented, like every example here):

```text
TK 0001xxxx9 -250,000VND luc 12:31 24/12. SD 4,120,000VND. ND: NGUYEN VAN A chuyen tien an trua
```

You get this:

| Time | Direction | Amount | Balance | Counterparty | Memo | Category |
| :-- | :-- | --: | --: | :-- | :-- | :-- |
| 2026-12-24 12:31 | out | 250000 | 4120000 | NGUYEN VAN A | chuyen tien an trua | Food |

```mermaid
flowchart LR
  A[Bank notification] --> W
  B[Screenshot] --> W
  W([tienbay reads it]) --> T[(Your table)]
  T --> S[Google Sheets, Notion]
  T --> R[Daily Telegram report]
  T --> Q[Your AI agent]
```

It is built for Vietnamese bank messages and amounts in VND. OTP codes and promotions are skipped, and so is a repeat of the same message within 10 minutes. Connect an AI agent and you can ask how much went on food this week. The agent can read your table but never change it.

Reading notifications automatically needs iOS 27. On an older iPhone, share a screenshot instead.

> [!WARNING]
> An AI model reads the messages, and nobody has measured how often it is wrong. A blurry screenshot can give you a wrong amount with nothing to flag it, and iOS does not pass on every notification. Check your rows against your bank statement.

## Deploy

You need a Cloudflare account and a GitHub or GitLab account. Run `openssl rand -hex 32` twice and save both results: one is your `INGEST_KEY`, the other your `MCP_KEY`. Then click:

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/quocnguyenx43/tienbay)

Paste the two keys when it asks, and leave the other six fields empty. Then open `<your app URL>/setup` and scan the QR code with your iPhone. The page opens there and adds the two shortcuts with you, one tap each. iOS then needs you to turn the automation on. You can also [build them by hand](shortcuts/README.md).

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

Messages, screenshots and transactions stay in your Cloudflare account. Workers AI reads them there, and a row leaves only for the services you turn on. There are no analytics. The key on your phone can add messages but cannot read anything back.

The original text of every message is kept until you delete it, OTP codes included. Screenshots expire after 90 days. [More on privacy](docs/reference.md#privacy).

## Buy me a coffee

If tienbay helped you find where your money went, some of it can fly to me.

From anywhere: [send it with PayPal (https://www.paypal.com/paypalme/quocnguyenx43)](https://www.paypal.com/paypalme/quocnguyenx43).

From Vietnam: scan this with MoMo or any bank app that reads VietQR.

<img alt="MoMo and VietQR code to send a coffee to the author of tienbay" src="docs/images/momo-qr.jpg" width="260">

## More

- [Set up the iPhone Shortcuts](shortcuts/README.md)
- [Turn on Google Sheets, Notion or Telegram](docs/channels.md)
- [Connect an AI agent over MCP](docs/ai-agents.md)
- [Look up endpoints, settings and free plan limits](docs/reference.md)
- [Run it locally or release a version](docs/development.md)

tienbay starts from the idea in [ios-bank-noti-api](https://github.com/khoa95hg/ios-bank-noti-api). [firela-bot](https://github.com/fire-la/firela-bot) does personal finance capture on Workers too.

[MIT](LICENSE)
