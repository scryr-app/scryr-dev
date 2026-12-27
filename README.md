# 🔮 Scryr

**Laptop benchmark branch** · [Ubuntu](bakeoffs/laptops/results/ubuntu/) · [Windows 11](bakeoffs/laptops/results/windows-11/) · [macOS](bakeoffs/laptops/results/macos/) · [Shared protocol](bakeoffs/laptops/)

Define your architecture in Python `.scry` manifests. Follow a request through
the Map, compare environments and inspect tests, vulnerabilities, settings
and live metrics on the services that produced them.

[Get started](https://scryr.dev/getting-started/) · [Explore Northwind Commerce](https://scryr.dev/northwind-walkthrough/) · [Add a collector](https://scryr.dev/collectors/)

[![CI](https://github.com/scryr-app/scryr-dev/actions/workflows/ci.yml/badge.svg)](https://github.com/scryr-app/scryr-dev/actions/workflows/ci.yml)

Scryr is pre-1.0 software licensed under the [MIT License](LICENSE).

## Build and run from source

Install [mise](https://mise.jdx.dev/getting-started.html) and Git, then:

```bash
git clone https://github.com/scryr-app/scryr-dev.git
cd scryr-dev
mise install
mise run contribute:setup
mise run release:build
./crystal/target/release/scryr serve --server-only
```

Open `http://127.0.0.1:8000`. The binary embeds the map UI and Python SDK.
Use `scryr serve` from a repository containing `index.scry` to format, check, and load
its diagrams automatically. `--server-only` serves existing uploaded maps without
reading or modifying local manifests. Add `--watch` to reload after source edits.
This workflow needs no Clerk, Turso, Fly, or other cloud account. The build and first manifest
execution need internet access to download dependencies and managed Python.

Local mode grants requests a shared writable identity. Keep it bound to loopback.
Only run trusted `.scry` files: manifests execute Python code.

To generate an artifact from a bundled sample:

```bash
./crystal/target/release/scryr inspect schema \
  --path tests/samples/mern/index.scry --manifest-dir manifest
```

Release automation builds Linux and macOS archives for x86_64 and ARM64, with
SHA-256 checksums, as draft GitHub Releases. Maintainers review and publish them;
see available builds on the [releases page](https://github.com/scryr-app/scryr-dev/releases).
The distribution workflow publishes the CLI through Homebrew.

## Develop and contribute

- `manifest`: Python SDK, `.scry` examples, and Python tests.
- `crystal`: Rust GraphQL server, SQLite/Turso persistence, and CLI.
- `map`: React/Three.js frontend.

```bash
mise run contribute:setup
mise run contribute:oss # Rust reload + Vite HMR, local SQLite
mise run pre-commit     # Apply fixes, then run all CI checks
```

Use `mise run verify` for the full checks without applying fixes. Component
checks are `verify:manifest`, `verify:crystal`, and `verify:map`.
`mise run release` and `mise run deploy` show the maintainer workflows and inputs.

### Collect test results

The Scryr CLI block in `index.scry` declares `scryr-checks` for lint and
type-check outcomes and `scryr-tests` for JUnit results. With a local Scryr
server running, load the diagram, generate the reports, and collect them:

```sh
revision="$(git rev-parse HEAD)"
scryr push --git-commit-sha "$revision" --endpoint http://127.0.0.1:8000/graphql
mise run contribute:health:report
mise run contribute:verification:report
scryr collect scryr-checks --git-commit-sha "$revision" --endpoint http://127.0.0.1:8000/graphql
scryr collect scryr-tests --git-commit-sha "$revision" --endpoint http://127.0.0.1:8000/graphql
```

Run collection after the suite finishes, including when tests fail. Add
`--dry-run` to preview the observation. Provide `--git-commit-sha` if you know
which revision produced the report. In GitHub Actions, Scryr also reads the
workflow commit and run details from the environment. The **Tests** card
shows the collected checks and structured test results.

### Collect Vulnerabilities results

With Trivy 0.65.0 or newer installed and a local Scryr server running, scan the
current committed source and collect dependency findings for the CLI block:

```sh
mise run contribute:security:report
scryr push --git-commit-sha "$(git rev-parse HEAD)" --endpoint http://127.0.0.1:8000/graphql
scryr collect scryr-security --git-commit-sha "$(git rev-parse HEAD)" --endpoint http://127.0.0.1:8000/graphql
```

Open the block's **Vulnerabilities** card to see the scanned commit, finding severity,
affected packages, and available fixes. Rerun the report task to refresh the scan.

### Collect Performance results

Declare a k6 collector on a block and import the JSON summary from a load test
with `scryr collect checkout-performance --git-commit-sha "$TESTED_COMMIT"`.
Set `TESTED_COMMIT` to the full SHA of the service version under test.
Look for throughput, p95 latency and HTTP error rate under **Metrics** when
enabled, or **Tests** otherwise. See the
[k6 collector example](crystal/crystal-cli/README.md#performance-evidence-k6).

Read [CONTRIBUTING.md](CONTRIBUTING.md) for local development and pull requests,
[CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community expectations.
Report bugs through the [issue templates](https://github.com/scryr-app/scryr-dev/issues/new/choose).
Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).
See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for redistributed materials.
