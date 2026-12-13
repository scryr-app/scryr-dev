# Scryr CLI

`scryr` executes `.scry` or Python manifest files and turns their public
`Manifest`, `Diagram`, and `Forge` objects into artifacts for the Scryr map and
developer tooling.

From the workspace, run it with Cargo:

```bash
cargo run -p crystal-cli -- <command>
```

After installation, use the binary directly:

```bash
scryr <command>
```

## Primary workflows

Run these commands from your own repository. The default entrypoint is `index.scry`.
Use `--path` for a different file and `--manifest-dir` for a different project root.
Paths passed to `--path` are relative to `--manifest-dir` (or absolute).

When uploading with `scryr push` or `scryr serve`,
the diagram group is its parent folder relative to `--manifest-dir`. For example,
`--path services/catalog/index.scry` assigns the group `services/catalog`.
An entrypoint directly in the project root has no group; these diagrams appear
first in the map dropdown without a group heading.

```bash
scryr check
scryr format
scryr lint --fix
scryr push
scryr serve --watch
scryr report tests --run-id "$GITHUB_RUN_ID" --observed-at "$RESULTS_COMPLETED_AT"
scryr report actions
scryr query --list
scryr query request_latency --json
```

## Check, format, and lint

`scryr check` checks formatting, lint, and Python types, then executes the manifest
once, serializes JSON, and validates Scryr diagram rules. It requires at least one
public `Diagram`, unique diagram identifiers, and valid references to public
`Manifest` objects. Failures identify the stage and return a nonzero exit status.
Check does not rewrite source files or contact Scryr/provider APIs. Manifest
execution itself runs user Python code and may have whatever effects that code defines.

`scryr format` rewrites the entrypoint and reachable local `.scry`/`.py` imports.
`scryr format --check` reports formatting differences without writing.
`scryr lint` reports lint errors; `--fix` applies only safe fixes. Formatting and
linting do not execute user code or format unrelated Python files. Existing Ruff
configuration is honored, and `.scry` files are treated as Python. Unused-import
warnings are suppressed because public imports can export Scryr objects. Hyphenated Scryr
declarations retain their original names. Type checking uses temporary Python
mirrors to resolve `.scry` imports and maps diagnostics back to original paths.

The managed runtime pins uv 0.13.12, Ruff 0.17.6, and ty 1.1.0, including ty's built-in
Pydantic v2 support. The SDK workspace uses `uv check` for Python files. The CLI passes
its exact set of normalized source mirrors to ty so that checks follow the manifest's
local imports. Tool provisioning can download dependencies on first use.

## Serve locally

```bash
scryr serve
scryr serve --watch --port 9000
scryr serve --no-format --no-open
scryr serve --server-only --sample mern
```

By default, `serve` starts the embedded UI and GraphQL server, waits for readiness,
formats sources, runs all checks, uploads the validated artifact to that server,
and opens the UI. `--watch` repeats on source changes. Local loading always uses
the server's actual host and port, even when a cloud endpoint is configured.
Validation failures are printed in the terminal; the server stays available and
the previous valid diagram remains loaded. Without `--watch`, initial loading runs once.

Open the Python editor in the UI to load the selected diagram's actual `index.scry`.
**Run** executes the real Scryr SDK in an isolated Pyodide worker, then validates
the local source using the CLI's native checks. A successful run atomically
replaces the registered entrypoint and updates every diagram declared by it.
This works with plain `scryr serve`, with `--watch`, and on custom ports; no Vite
server or repository checkout is needed by an installed binary.

Syntax/validation errors leave the last saved file and diagram intact. External
edits are detected; a conflicting browser draft is retained and must be copied
or discarded with **Reload source** before saving. Supporting `.scry`/`.py` imports
are available to Python but are not editable through this single-file editor.
Local file editing requires a loopback bind address and the same-origin UI;
explicit loopback `CORS_ALLOWED_ORIGINS` also support Vite development.

In cloud/server-only mode, Run saves the organization's stored source snapshot
and all its diagram artifacts in one transaction; it does not write the server's
filesystem or commit to Git. Cloud write permissions are enforced by the server.
Pyodide and its pinned Python packages require access to the jsDelivr CDN on
first execution. A cancelled or timed-out Python run is not saved. Once saving
starts, wait for its result. If the local process is interrupted while committing,
restart `scryr serve` to regenerate artifacts from the authoritative disk source.

- `--server-only`: do not read, format, execute, or upload a local manifest. Use in deployments.
- `--no-format`: verify formatting without changing source files.
- `--no-open`: do not launch a browser.
- `--host`: bind interface (default `127.0.0.1`).
- `--port`: TCP port (default `8000`).
- `--sample`: persisted artifact selection; no default sample.
- `--auth-mode`: `local` (default) or `clerk`.

`DATABASE_URL`, `SCRYR_SQLITE_PATH`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`,
`CLERK_SECRET_KEY`, and `CORS_ALLOWED_ORIGINS` remain server environment settings.

## Shared manifest options

These options are accepted by check, format, lint, push, serve, export, inspect, and query:

```bash
--path <file>          Manifest file to execute. Defaults to index.scry.
--manifest-dir <dir>   Manifest project root. Defaults to the current directory.
--scryr-dir <dir>      Scryr-managed local state directory.
```

For local execution, Scryr manages the Python runtime itself. On first use it
installs Scryr's pinned `uv` from Astral's official standalone installer into
`<scryr-dir>/bin`, installs uv-managed Python into `<scryr-dir>/python`, creates
per-project venvs under `<scryr-dir>/python-envs`, and keeps the package cache
under Scryr-managed state. It does not use or modify a system `uv` or system
Python installation.

Local generation uses the embedded Python SDK by default, even when the manifest
directory contains an unrelated `pyproject.toml`. Add a `scryr.toml` file directly
inside `--manifest-dir` to explicitly use that directory's Python project instead.
An empty `scryr.toml` is sufficient; its contents are not currently parsed.

Project mode still requires `pyproject.toml` with the Python `scryr` dependency
and an up-to-date `uv.lock`, because uv uses those files for
`uv sync --no-dev --locked`. `scryr.toml` selects this mode; it does not replace
uv's dependency metadata. Without it, Scryr runs its embedded adapter using
`uv run --no-project` and a dedicated script environment.

### Embedded Python SDK

The standalone OSS CLI packages the Python SDK from `manifest/scryr`. Before
the Rust CLI is compiled, `mise run internal:embed:manifest` refreshes the crate-local
copy at `crystal/crystal-cli/static/scryr-sdk`, removing build and cache files.
`crystal/crystal-cli/build.rs` validates that copy and generates the embedded
asset list used by the binary. Changes to `manifest/scryr` therefore require
running the sync step before rebuilding the CLI.

Forge exports also accept:

```bash
--forge <identifier-or-variable>
```

Use `--forge` when a manifest file defines multiple public `Forge` instances.

## `push`

Executes the manifest, generates schema and diagram-scoped map artifacts, and
persists them through the configured GraphQL API.

```bash
scryr push --path index.scry
```

The displayed source path includes the current folder by default, for example
`my-project/index.scry`. With an explicit `--manifest-dir`, the displayed path
is relative to that directory.

When no endpoint is configured, `push` defaults to
`http://127.0.0.1:8000/graphql` and uses tokenless local authentication unless `SCRYR_TOKEN` is explicitly set. Required for
hosted Clerk-backed uploads:

```bash
scryr auth login
```

Relevant environment variables:

```bash
SCRYR_ENDPOINT
SCRYR_CLERK_ORG_ID
SCRYR_GIT_COMMIT_SHA
```

`push` validates before uploading and reuses the generated JSON without executing
the manifest again. It prints the deployment UI URL. Export and inspect commands
print artifacts to stdout; progress and deprecation messages go to stderr. Localhost, `127.0.0.1`, and `[::1]`
GraphQL endpoints use tokenless local auth; all other endpoints require `SCRYR_TOKEN` or a cached Clerk OAuth token.

Endpoint precedence is `--endpoint` (alias `--graphql-url`), `SCRYR_ENDPOINT`,
legacy `SCRYR_GRAPHQL_URL`, then loopback using `PORT` or port 8000. This applies
to push, report, and query.

## `inspect types`

Prints JSON metadata describing declared and runtime field types for public
top-level Scryr objects.

```bash
scryr inspect types --path index.scry
```

This is useful for debugging manifests, validating `.scry` imports, and building
editor or inspection tooling.

## `inspect schema`

Prints the serialized Pydantic JSON schema for Scryr's top-level models.

```bash
scryr inspect schema --path index.scry
```

The output contains schemas for:

- `Manifest`
- `Forge`
- `Diagram`

## `export mise`

Prints a selected `Forge` as `mise.toml`.

```bash
scryr export mise --path index.scry --forge "MERN Forge"
```

It renders modeled Forge sections such as:

- `[tools]`
- `[env]`
- `[vars]`
- `[tasks]`
- `[settings]`
- `[plugins]`

## `export compose`

Prints Docker Compose YAML for service tools declared in the selected `Forge`.

```bash
scryr export compose --path index.scry --forge "MERN Forge"
```

Currently supported service tools:

- `postgres` / `postgresql`
- `mongodb` / `mongo`
- `redis`
- `mysql`
- `mariadb`

Tool versions become Docker image tags. For example:

```python
Forge(
    identifier="MERN Forge",
    tools={
        "mongodb": "8",
        "redis": "7",
    },
)
```

Generates services using `mongo:8` and `redis:7`.

## `export devcontainer`

Prints a `devcontainer.json` for the selected `Forge`.

```bash
scryr export devcontainer --path index.scry --forge "MERN Forge"
```

The generated devcontainer:

- uses `mcr.microsoft.com/devcontainers/base:ubuntu`
- installs mise in `postCreateCommand`
- runs `mise install`
- runs `mise run install` when the Forge defines an `install` task
- copies primitive Forge env values into `containerEnv`
- adds VS Code extensions for known tools such as Node, Python, Rust, and Terraform

## `auth login`

Starts the Clerk OAuth login flow and stores local CLI tokens for hosted
uploads. Local no-cloud uploads do not require this command.

```bash
scryr auth login
```

Use this before `push`.

Optional environment overrides:

```bash
SCRYR_CLERK_PUBLISHABLE_KEY
SCRYR_CLERK_OAUTH_CLIENT_ID
SCRYR_CLERK_OAUTH_SCOPES
```

## `auth whoami`

Prints the currently authenticated Clerk subject.

```bash
scryr auth whoami
```

If the stored access token is stale and a refresh token is available, the CLI
attempts to refresh it.

## `auth logout`

Deletes local Scryr CLI OAuth state.

```bash
scryr auth logout
```

## Examples

Run against the MERN sample:

```bash
cargo run -p crystal-cli -- inspect types --path ../manifest/tests/samples/mern/index.scry --manifest-dir ../manifest
cargo run -p crystal-cli -- export mise --path ../manifest/tests/samples/mern/index.scry --manifest-dir ../manifest --forge "MERN Forge"
cargo run -p crystal-cli -- export compose --path ../manifest/tests/samples/mern/index.scry --manifest-dir ../manifest --forge "MERN Forge"
cargo run -p crystal-cli -- export devcontainer --path ../manifest/tests/samples/mern/index.scry --manifest-dir ../manifest --forge "MERN Forge"
```

Upload a sample to a local GraphQL server:

```bash
cargo run -p crystal-cli -- push --path ../manifest/tests/samples/mern/index.scry --manifest-dir ../manifest
```

## Report existing results

Declare a stable manifest `identifier`:

```python
from scryr import Diagram, Manifest

api = Manifest(
    identifier="services/api",
    title="API",
)
diagram = Diagram(title="System", manifests=[api])
```

```bash
scryr report tests --manifest api --file results/junit.xml --run-id "$GITHUB_RUN_ID" --observed-at "$RESULTS_COMPLETED_AT"
scryr report actions --manifest api --event-file workflow-run.json
```

Supply input settings with flags such as `--file`, `--format`, `--suite`,
`--workflow-id`, `--branch`, and `--jobs-file`. The former Tests and CICD section
declarations have been removed from the SDK. Multiple manifests require `--manifest` (public variable,
title, or identifier). Reporting executes the manifest to resolve its declarations;
it does not run tests, regenerate diagrams, or automatically push diagrams.

Explicit `--manifest-id` without `--path` or `--manifest` retains the existing
Python-free reporting mode. Test reporting still requires a run ID and a stable
source completion time (`--observed-at`); `GITHUB_RUN_ID` supplies the former in CI.

Actions reporting reads `workflow_run` events from `GITHUB_EVENT_PATH` or
`--event-file`. Automatic branch selection uses `GITHUB_TOKEN` to check main,
master, then the repository default; `--branch` avoids that lookup.
The optional jobs file is a complete GitHub jobs API response with `total_count`
and `jobs`; combine all pages first. Every job must belong to the exact workflow
run and attempt. Jobs enrich existing run history, and identical retries are idempotent.

The existing `report coverage`, `report dependencies`, and `report deployment`
commands remain supported. All reporters support `--dry-run` and `--json`.

### Test evidence on Tests cards

Each JUnit collector supplies a report to the block's Tests card.
Its `identifier` selects the collector in the CLI and identifies the stored report.
Its `title` appears inside the card. The `report_path` is relative to `index.scry`.

```python
from scryr import JUnitCollector, Manifest

storefront = Manifest(
    title="Storefront",
    identifier="commerce/storefront",
    collectors=[
        JUnitCollector(identifier="store-unit", title="Unit Tests",
                   report_path="reports/unit.xml"),
        JUnitCollector(identifier="store-browser", title="Playwright",
                   report_path="reports/browser.xml"),
    ],
)
```

Configure each test runner to write a complete JUnit XML file, including when
a test fails. Push the diagram for the revision under test, then collect each
report against the same endpoint and commit:

```sh
scryr push --git-commit-sha "$GITHUB_SHA"
scryr collect store-unit --git-commit-sha "$GITHUB_SHA"
scryr collect store-browser --git-commit-sha "$GITHUB_SHA"
```

For local runs, use the full SHA of the tested revision. In GitHub Actions
the collector reads `GITHUB_SHA` and the workflow run URL automatically.
The chart displays test outcomes for the diagram commit. Enlarge the card to
inspect individual cases and measured durations.
Use `--dry-run` to preview a collector's output or set `every_seconds` to schedule it
with `scryr collect --watch`.

Existing manifests can still declare one `JUnitVerification(report_path=...)`
and reference it from one `JUnitCollector(identifier=...)`. That form
also supports a `connection` naming the outgoing dependency the suite verifies.

### Check summaries on the Tests card

Add a stable manifest ID and declare
`HealthCollector(identifier="api-health", report_path="reports/health.json")`.
Have the CI job run its checks and write a JSON summary after they complete.
Write the file even when a check fails. The file contains the observed status
for each executed or skipped check:

```json
{
  "checks": [
    {"name": "ruff", "category": "lint", "status": "passed"},
    {"name": "ty", "category": "type-check", "status": "failed"},
    {"name": "pytest", "category": "test", "status": "skipped"}
  ]
}
```

Run `scryr collect api-health` in GitHub Actions, where `GITHUB_SHA` identifies
the revision. If CI checks a different revision, or collection runs locally,
pass the full tested commit with `--git-commit-sha`. The collector uses the
file's modification time as the observation time. JUnit collectors can still
provide test totals and the connection to highlight when a test fails.

### Vulnerabilities

Give the block a stable `identifier` and declare one or more collectors.
Each source appears in the same Vulnerabilities card. Report paths are relative
to the manifest entrypoint.

```python
from scryr import (
    CycloneDXCollector,
    GitHubRepository,
    GitHubVulnerabilitiesCollector,
    Manifest,
    SARIFCollector,
    SPDXCollector,
    TrivyCollector,
)

api = Manifest(
    identifier="api",
    collectors=[
        TrivyCollector(identifier="api-trivy", report_path="reports/trivy.json"),
        SARIFCollector(identifier="api-sarif", report_path="reports/scan.sarif"),
        CycloneDXCollector(identifier="api-cdx", report_path="reports/scan.cdx.json"),
        SPDXCollector(identifier="api-spdx", report_path="reports/scan.spdx.json"),
        GitHubVulnerabilitiesCollector(
            identifier="api-dependabot",
            github_repository=GitHubRepository(owner="acme", identifier="service"),
            github_path="api",
        ),
    ],
)
```

Use `scryr collect NAME` against the endpoint used to push the diagram.

- `trivy` reads native Trivy JSON. Existing `security=TrivySecurity(...)`
  declarations continue to supply a report path for a Trivy collector.
- `sarif` reads SARIF 2.1.0 findings from a vulnerability or code scanning run.
  Use vulnerability-only input when a scanner also reports secrets.
- `cyclonedx` reads CycloneDX JSON and links findings to their components.
  An inventory without a vulnerability section is scanned with local Trivy.
- `spdx` reads SPDX 3 JSON-LD with Security relationships. SPDX 2.2 or
  2.3 JSON inventories are scanned with local Trivy.
- `github-vulnerabilities` retrieves open alerts using the authenticated
  `gh` CLI or a named `token_env`. Set `github_alerts="code-scanning"` for GitHub
  code scanning. The default is Dependabot. Give the token read permission for
  the selected alert stream. The repository defaults to the block's delivery
  repository if configured. An optional `github_path` limits the alerts to a
  repository-relative file or directory.

Pass the full scanned commit via `--git-commit-sha` or `GITHUB_SHA` for local
reports. Trivy can also supply the commit in its report and an image digest
when available. GitHub alert collections show the repository state at the time
of collection and carry no scanned commit. Findings stay grouped by collector
because more than one source can report the same advisory. The severity summary
counts findings across the displayed scans. Expand **Individual findings** and
choose **Export raw report** to download the original scanner JSON. For GitHub
collectors the download contains the original alert objects matching the collector's
path. Reports collected before export support require recollection for a download.

### Setting evidence

Declare a `settings` collector for each configuration layer and use
`scryr collect <collector-identifier>` to import its projected CLI output. The
[SDK's Setting card guide](../../manifest/scryr/README.md#setting-card) shows
the report format and a Docker Compose and mise example.

### Secret availability

Declare each required environment variable by name and environment, for example
`secrets=[SecretRequirement(identifier="DATABASE_URL", environment="staging")]`, and
add `SecretPresenceCollector(identifier="api-secrets")` to the same
manifest. Run this collector in the trusted job that receives those variables:

```sh
scryr collect api-secrets --environment staging
```

The collector checks only the selected environment's declared names. An unset or
empty variable is marked missing. The report contains the names, environment,
statuses, and observation time. Availability in the runner is reported as of
that observation. Use `--dry-run` to inspect the presence-only payload. The
Setting card lists secret names.

### Live metrics

Declare a named [metrics collector](../../manifest/scryr/README.md#metrics-card)
in `index.scry` and run `scryr collect <collector-identifier>` from a runner with
access to the configured Prometheus-compatible query server. Point the source
at the server's base URL. Scryr appends `/api/v1/query_range`. If the backend
requires a bearer token, set the environment variable named by `token_env`
on the runner.

Send OpenTelemetry data to the backend separately. Scryr reads the configured
range queries and uploads the bounded results. A failed query is recorded as
failed even when other queries in the same collection succeed. To refresh live
observations automatically, set the collector's `every_seconds` and run
`scryr collect <collector-identifier> --watch`.

### Performance evidence (k6)

Add a stable manifest ID and declare one named k6 collector on the block
that owns the customer workflow:

```python
from scryr import K6Collector, K6Performance, Manifest

checkout = Manifest(
    title="Checkout API",
    identifier="checkout-api",
    performance=K6Performance(
        report_path="results/checkout-k6.json",
        scenario="Checkout",
        environment="staging",
    ),
    collectors=[K6Collector(identifier="checkout-performance")],
)
```

Run your load test against the intended environment and write the default
`handleSummary(data)` object to the configured path. For example, save this
as `checkout.js` and supply the URL of a staging test endpoint:

```javascript
import http from "k6/http";

export const options = {
    scenarios: {
        checkout: {
            executor: "constant-arrival-rate",
            rate: 20,
            timeUnit: "1s",
            duration: "15s",
            preAllocatedVUs: 10,
        },
    },
    thresholds: {
        http_req_duration: ["p(95)<400"],
        http_req_failed: ["rate<0.01"],
    },
};

export default function () {
    http.get(__ENV.CHECKOUT_URL, { redirects: 0 });
}

export function handleSummary(data) {
    return { "results/checkout-k6.json": JSON.stringify(data) };
}
```

Scryr expects the default summary with exactly these two threshold expressions.
Change the numeric bounds for your service. Leave k6's
`--new-machine-readable-summary` flag off and include `p(95)` if setting custom
summary trend statistics. The summary path is relative to the manifest
entrypoint. The example assumes k6 runs from that same directory.

Serve or push the diagram first. In CI, collect successful runs and runs that
finish with k6's threshold-failure exit code (99). Preserve the k6 exit status
so CI can enforce the thresholds. Remove the previous summary before running
the test so a startup error cannot cause an earlier report to be collected:

```sh
mkdir -p results
rm -f results/checkout-k6.json
status=0
k6 run checkout.js || status=$?
case "$status" in
    0|99)
        scryr collect checkout-performance --git-commit-sha "$TESTED_COMMIT" || exit 1
        ;;
esac
exit "$status"
```

Set `TESTED_COMMIT` to the full Git hash of the service version under test.
Pass `--report-url` with a link to the full report when available. GitHub Actions
supplies the workflow run link by default and can supply the commit through
`GITHUB_SHA` when the workflow checks out the exact version being tested. Use
`--dry-run` to inspect the observation before uploading. The card shows measured
requests per second, p95 latency and HTTP error rate against the thresholds,
the tested commit, and the summary file's modification time.

### GitHub builds and releases

Use `scryr collect` from the directory containing your trusted `index.scry`.
The manifest's `delivery` selects the GitHub repository, workflow, artifacts,
and environments. Its `collectors` list names the local jobs that pull that data:

```python
from scryr import GitHubDeliveryCollector, Manifest

api = Manifest(
    title="Payments API",
    identifier="payments-api",
    delivery=payments_delivery,  # The GitHubDelivery defined in this file.
    collectors=[
        GitHubDeliveryCollector(identifier="github-delivery", every_seconds=900, token_env="SCRYR_GITHUB_TOKEN"),
    ],
)
```

Set the named variable in the runner's environment to a GitHub token with read
access to the selected sources, or omit `token_env` to use normal GitHub CLI
authentication. Only the variable name belongs in source. Scryr upload credentials
and the endpoint are configured separately, as for `scryr push`.

```sh
scryr collect github-delivery --dry-run  # Run one collector and preview its output
scryr collect                            # Run all collectors once
scryr collect --watch                    # Run scheduled collectors locally
```

Watch runs each scheduled collector immediately, then waits its configured
interval after each attempt. Restart the process after editing the manifest.
Omit `every_seconds` for
manual collection. Pass `--environment` whenever the selection includes a
secret-presence collector. Serve or push the diagram to the same Scryr endpoint to view
the collected evidence. Existing delivery manifests also work with one-shot
collector using their manifest identifier as the collector identifier.

Configure `Manifest.delivery` in `index.scry`, then collect its selected GitHub
workflows, release assets, and deployment environments:

```bash
gh auth login
scryr collect github-delivery --task verify
```

The collector uses the open-source `gh` executable and its existing authentication.
GitHub remains the hosted data source. Repository, Actions, and deployment read
access are required for the configured sources. Credentials are never stored in
the manifest or uploaded report. The collection actions are typed definitions in
`GitHubDelivery.tasks`; Forge installs the tools. Opening the card or editing the
manifest does not execute the collector.

`--task collect` selects `delivery.tasks.collect`; `--task verify` selects
`delivery.tasks.verify`. Omitting `--task` selects `collect`. Each task has a
`limit` from 1 to 100 and a `verify_attestations` boolean. Existing declarations
without `tasks` default to a limit of 20 for both tasks, with verification disabled
for `collect` and enabled for `verify`. Partial task declarations retain those
defaults. Explicit task settings are honored, including disabling verification
in the verify task.

`--limit` overrides the selected task's history bound. `--verify-attestations`
enables verification regardless of the task's default; omitting it preserves the
declared setting. `--dry-run` performs collection and validation but prints the report
without uploading it. `--file snapshot.json` imports a previously collected typed
snapshot while still validating it against the selected manifest configuration.
Offline import does not execute collection or verify attestations; it rejects
`--task verify`, `--verify-attestations`, and a collect task configured to verify.
The dry-run output is the upload envelope; its `report.data.snapshot` member is
the object accepted by `--file`. Reimporting that exact snapshot preserves its
observation time and is idempotent.
Native provider failures stop collection instead of reporting an empty successful
history. Optional runtime or compatibility collection failures are recorded as
source errors while retaining the independently collected native delivery data.

The default verify task, or `--verify-attestations`, downloads release assets (up to 256 MB each),
checks their SHA-256 digest, and runs `gh attestation verify` with the configured
repository and build signer workflow. It requires a GitHub CLI version supporting
`--signer-workflow`. Failed or unavailable verification remains unknown; it never
becomes verified from a successful build. Reusable signer workflows that differ
from the configured build workflow are not currently supported. Evidence collection is
bounded to 45 seconds per CLI invocation.

For explicit source-to-deployment links, create the GitHub deployment with
`payload.scryr` containing a `scryr.delivery.v1` record. Omit `deploymentId` when
creating it; Scryr binds the link to the enclosing GitHub deployment ID. A supplied
conflicting ID is rejected. Runtime and compatibility report artifacts must each
contain one root `report.json` with their configured schema. Scryr accepts them
only from successful runs of the selected workflow in the selected repository,
excluding pull-request events, and checks the manifest and environment identity.
Report artifacts and extracted contents are limited to 2 MB. The latest matching
report within the bounded run history is used; missing or expired artifacts are
not treated as successful verification.

Workflow success, release publication, and deployment success are separate facts.
A successful GitHub deployment does not prove what is running. Runtime and
compatibility reports must be produced by configured workflows that actually
inspect the environment and test the candidate version. Missing evidence stays
unknown; expired evidence stays stale. Artifact provenance is not a reproducible
build claim. Rollback availability and provenance checks require the digest of a
runnable output. Actions artifacts and recognized release archives carry archive
checksums. OCI images carry runnable digests. A GitHub release asset with an
ambiguous file type has unknown digest identity. In an imported snapshot, an
inventory producer can set the artifact's `digestIdentity` to `"runnable"` when
it verifies that the checksum identifies the deployable file itself.

## Query declared providers

```bash
scryr query --list
scryr query page_views --manifest api
scryr query page_views --json --endpoint https://your-scryr.example/graphql
```

Query names come from `analytics.queries` in the local manifest. Listing executes the manifest but makes no provider request.
Duplicate query names require a manifest selector. Queries execute through a
running Scryr server and its organization-scoped `SCRYR_METRICS_CONNECTIONS_FILE`
connections; they do not publish the local manifest. Provider failures return a
nonzero exit status. JSON output includes timestamps, status, values, and units.
PostHog uses declared HogQL aggregates. Credentials remain in server connections, outside artifacts.

## Export and inspect

`export json` prints checked diagram JSON. `export mise`, `export compose`, and
`export devcontainer` operate on Forges and do not require a Diagram.
`inspect types` prints runtime metadata; use `check` for static type checking.
`inspect schema` prints the SDK's JSON schema.

## Migration

| Removed command | Canonical command |
| --- | --- |
| `generate upload` | `push` |
| `generate types` | `inspect types` |
| `generate schema` | `inspect schema` |
| `generate mise` | `export mise` |
| `generate compose` | `export compose` |
| `generate devcontainer` | `export devcontainer` |
| `report-action-status` | `report actions` |

These legacy commands have been removed. The hidden `generate artifact-json`
command has also been removed; use `export json` for checked diagram JSON.
Existing persisted artifacts remain readable.
Deployments that previously used `serve` must add `--server-only` to retain
server-only behavior. Docker and repository server scripts have been updated.
