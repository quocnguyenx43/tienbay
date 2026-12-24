# Appflare Manifest

`appflare.jsonc` is the catalog entry for [Appflare](https://github.com/appflare/catalog). tienbay is not listed there.

## Submit to the Official Catalog

The catalog needs 50 GitHub stars on the app repository. A pull request below that number is closed automatically.

1. Make sure the repository has at least 50 stars.
2. Create the tag `v0.1.0` and push it.
3. Get the commit of the tag with `git rev-parse "v0.1.0^{commit}"`. The commit of a release tag, which the manifest needs as `source.sha`, is also shown by `git rev-list -n 1 vX.Y.Z`.
4. Replace the forty zeros in `source.sha` with that 40-character commit. The zeros pass the schema, but they are not a real commit.
5. Copy `appflare.jsonc` to `apps/tienbay/appflare.jsonc` in a fork of [appflare/catalog](https://github.com/appflare/catalog).
6. Follow [CONTRIBUTING.md](https://github.com/appflare/catalog/blob/main/CONTRIBUTING.md) to validate and open the pull request.

## Before 50 Stars

You can publish the same file in your own catalog. Follow [TEMPLATE.md](https://github.com/appflare/catalog/blob/main/TEMPLATE.md), then add the catalog in the Appflare manager under Settings > Catalogs.
