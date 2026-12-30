# Development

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

## iPhone Shortcuts

The QR code on `/setup` opens the iCloud link in `src/setup.ts`. To change the shortcut:

1. On a Mac, run `python3 scripts/build_shortcuts.py` and send `shortcuts/tienbay.shortcut` to an iPhone.
2. On the iPhone, open the shortcut, tap Automation, then Notification, and choose the bank apps.
3. On the iPhone, copy the iCloud link and replace `TIENBAY_LINK`. A Mac with macOS 26 drops the automation when it signs or shares a shortcut.
4. Before you publish the link, open `https://www.icloud.com/shortcuts/api/records/<id>` and download the file at `downloadURL`. Check that it contains `WFWorkflowTriggers` and no key.

## Website

The landing page is plain HTML, CSS and JavaScript in `site/`. Run `python3 -m http.server 4173 --directory site` to see it. A push to `main` that changes `site/` deploys it to GitHub Pages. `site/cover.png` is a screenshot of its first screen, used in the README and in link previews.

The setup page has its own copy of the icon and the heading font in `src/brand.ts`.

## Releases

To release, set the same version in `package.json` and `src/env.ts`. Commit the change, then push a tag `vX.Y.Z`. The Release workflow checks the code and creates the GitHub Release.

## Appflare

tienbay is not listed in the [Appflare catalog](https://github.com/appflare/catalog), which needs 50 GitHub stars first. The files in [appflare/](../appflare/) are the catalog entry: to submit it, set `source` to the commit of the latest release tag in `appflare.jsonc`, update the links in `MEDIA.md`, and copy the folder to `apps/tienbay/`. Follow the [catalog guide](https://github.com/appflare/catalog/blob/main/CONTRIBUTING.md).
