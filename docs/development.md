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

The QR codes on `/setup` open the iCloud links in `src/setup.ts`. To change a shortcut:

1. On a Mac, run `python3 scripts/build_shortcuts.py` and open the new files in `shortcuts/`.
2. Add them with made-up answers, never with your own key.
3. Copy the iCloud link of each one and replace the links in `src/setup.ts`.

## Releases

To release, set the same version in `package.json` and `src/env.ts`. Commit the change, then push a tag `vX.Y.Z`. The Release workflow checks the code and creates the GitHub Release.

## Appflare

tienbay is not listed in the [Appflare catalog](https://github.com/appflare/catalog), which needs 50 GitHub stars first. The files in [appflare/](../appflare/) are the catalog entry: to submit it, set `source` to the commit of the latest release tag in `appflare.jsonc`, update the links in `MEDIA.md`, and copy the folder to `apps/tienbay/`. Follow the [catalog guide](https://github.com/appflare/catalog/blob/main/CONTRIBUTING.md).
