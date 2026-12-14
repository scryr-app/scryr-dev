---
title: CLI reference
description: Check, format, serve, push, collect, report, query, inspect, and export Scryr manifests.
---

Run commands from the repository containing `index.scry`.

## Primary workflows

```sh
scryr check
scryr format
scryr lint --fix
scryr push
scryr serve --watch
```

## Check, format, and lint

### `scryr check`

Checks formatting, lint, Python types, manifest execution, serialization, and Scryr diagram rules. It requires at least one public `Diagram`, unique diagram identifiers, and valid references to public `Manifest` objects.

`check` does not rewrite source or contact Scryr/provider APIs. Manifest execution itself runs user Python code and can have whatever side effects that code defines.

### `scryr format`

Rewrites the entrypoint and reachable local `.scry`/`.py` imports. Use `scryr format --check` for a non-writing check.

### `scryr lint`

Reports lint errors. `scryr lint --fix` applies safe fixes. Existing Ruff configuration is honored, and `.scry` files are treated as Python.

## Serve locally

```sh
scryr serve
scryr serve --watch --port 9000
scryr serve --no-format --no-open
scryr serve --server-only --sample mern
```

`serve` starts the embedded diagram and GraphQL server, waits for readiness, formats and checks the source, uploads the artifact, and opens the browser.

- `--watch`: repeat after source changes.
- `--server-only`: do not read, format, execute, or upload a local manifest.
- `--no-format`: verify formatting without changing files.
- `--no-open`: do not launch a browser.
- `--host`: bind interface; default `127.0.0.1`.
- `--port`: TCP port; default `8000`.
- `--sample`: select a persisted sample artifact.
- `--auth-mode`: `local` or `clerk`.

## Shared path options

These apply to check, format, lint, push, serve, collect, query, export, and inspect:

```text
--path <file>          Manifest file. Defaults to index.scry.
--manifest-dir <dir>   Manifest project root. Defaults to the current directory.
--scryr-dir <dir>      Scryr-managed local state directory.
```

## Push

`scryr push` validates the manifest, generates schema and diagram artifacts, and persists them through the configured GraphQL API.

```sh
scryr push --path index.scry
```

Local endpoints use tokenless local authentication. Hosted Clerk-backed endpoints require `scryr auth login` first.

Endpoint precedence is `--endpoint`, `SCRYR_ENDPOINT`, legacy `SCRYR_GRAPHQL_URL`, then loopback using `PORT` or port 8000.

## Collect

Run a collector by its `identifier`. Start the server, push the diagram and generate the report first. The [Tests walkthrough](/tests/) supplies a complete example.

```sh
revision="$(git rev-parse HEAD)"
scryr push --git-commit-sha "$revision"
scryr collect api-tests --git-commit-sha "$revision" --dry-run
scryr collect api-tests --git-commit-sha "$revision"
```

- `--dry-run` previews the payload without uploading it. Collectors can still read files and contact providers.
- `--watch` runs scheduled collectors immediately and repeats at their declared `every_seconds` intervals. Use `scryr collect --watch` for all scheduled collectors or `scryr collect catalog-traffic --watch` for [one series](/metrics/).
- `--endpoint` selects the server. Keep it aligned with `push`. Set [`SCRYR_DEPLOYMENT`](/environments/) consistently for both commands.
- `--environment local` selects the [secret requirements](/settings/) to check on this runner.

## Report existing results

Use `report` when a job already has an observation and supplies its inputs directly. For recurring imports from configured paths, use `collect`.

```sh
scryr report tests --manifest api --file test-results/junit.xml \
  --run-id "$GITHUB_RUN_ID" --observed-at "$RESULTS_COMPLETED_AT"
scryr report actions --manifest api --event-file workflow-run.json
```

Provide a stable run ID and the actual completion timestamp for the suite. The Actions example reads a GitHub `workflow_run` event. Choose the component by public variable, title or identifier. Reporting leaves the diagram unchanged.

Other report commands accept coverage, dependency snapshots and deployments. Use `scryr report coverage --help`, `scryr report dependencies --help` or `scryr report deployment --help` for their inputs. Each supports `--json` and `--dry-run`.

## Query a provider

```sh
scryr query --list
scryr query page_views --manifest api --provider posthog --json
```

Listing executes the local manifest without contacting a provider. Substitute a listed identifier for `page_views`. A named query runs through the Scryr server using its configured provider connection. Use `--manifest` and `--provider` to disambiguate names. For continuously refreshed charts, configure a [Metrics collector](/metrics/).

## Inspect

```sh
scryr inspect types --path index.scry
scryr inspect schema --path index.scry
```

`inspect types` prints declared and runtime field metadata. `inspect schema` prints the Pydantic JSON schema for `Manifest`, `Forge`, and `Diagram`.

## Export

Use `scryr export json` for the generated diagram artifact. For development files, select a [Forge](/forge/).

```sh
scryr export mise --forge "Developer environment"
scryr export compose --forge "Developer environment"
scryr export devcontainer --forge "Developer environment"
```

Compose export currently supports PostgreSQL, MongoDB, Redis, MySQL, and MariaDB service tools declared in a `Forge`.

## Authentication

```sh
scryr auth login
scryr auth whoami
scryr auth logout
```

Local use needs no cloud login. Authentication commands manage the OAuth token used for hosted uploads.
