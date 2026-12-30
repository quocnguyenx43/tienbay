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

The buttons on `/setup` open the iCloud links in `src/setup.ts`. To change `tienbay`:

1. On a Mac, run `python3 scripts/build_shortcuts.py` and open `shortcuts/tienbay.shortcut`.
2. Add it with made-up answers, never with your own key.
3. Copy its iCloud link and replace `TIENBAY_LINK`.

`tienbay-automation` is made on an iPhone, because signing on macOS 26 drops the trigger. It has a Notification trigger and one action, Run Shortcut, which runs `tienbay` with the notification as input. Before you replace `AUTOMATION_LINK`, open `https://www.icloud.com/shortcuts/api/records/<id>`, download the file at `downloadURL`, and check that it contains `WFWorkflowTriggers`. A shared copy can lose the trigger.

## Releases

To release, set the same version in `package.json` and `src/env.ts`. Commit the change, then push a tag `vX.Y.Z`. The Release workflow checks the code and creates the GitHub Release.

## Appflare

tienbay is not listed in the [Appflare catalog](https://github.com/appflare/catalog), which needs 50 GitHub stars first. The files in [appflare/](../appflare/) are the catalog entry: to submit it, set `source` to the commit of the latest release tag in `appflare.jsonc`, update the links in `MEDIA.md`, and copy the folder to `apps/tienbay/`. Follow the [catalog guide](https://github.com/appflare/catalog/blob/main/CONTRIBUTING.md).
