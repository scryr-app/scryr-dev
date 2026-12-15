# Scryr

Scryr is a Python package for defining architecture manifests as typed Pydantic
models. Applications can use it as a library.

Use `Classification` from `scryr.types` for architectural roles and interfaces:

```python
from scryr import Manifest
from scryr.types import Classification

api = Manifest(title="API", classification=Classification.rest)
edge = Manifest(title="Edge", classification=Classification.reverse_proxy)
```

`Classification` includes existing roles such as `public_api`, `database`, and
`worker`, plus interface choices such as `rest`, `graphql`, `grpc`, and `sql`.
Additional infrastructure roles include:

- Traffic and networking: `load_balancer`, `reverse_proxy`, `cdn`, `dns`.
- Security and identity: `firewall`, `identity_provider`, `secrets_manager`.
- Background processing: `data_pipeline`, `workflow_engine`.
- Observability: `monitoring`, `log_collector`.
- Machine learning: `model_service`.

Values serialize as strings. `InterfaceType` remains an import alias for
`Classification`; its former tuple values and interface metadata properties
(`category`, `id`, and `description`) are no longer supported.

## Migrating an existing index.scry

Use `title` for display text and `identifier` for a stable key. If your manifest
already uses `label` as a key, rename that keyword to `identifier` and keep its value.

| Declaration | Display text | Identifier |
| --- | --- | --- |
| `Manifest` | `title`, formerly `name` | `identifier`, formerly `manifest_id` |
| `Diagram` | `title`, formerly `name` | The exported variable name |
| Collector | `title` on JUnit collectors, formerly `label` | `identifier`, formerly `name` |
| `Forge` | — | `identifier`, formerly `name` |

Use the collector identifier in `scryr collect`. Keep a manifest's identifier stable when
editing its title so existing report history still follows the block.

Choose a collector class for each report source. For example, replace
`Collector(name="api-tests", provider="junit")` with `JUnitCollector(identifier="api-tests")`.
For a collector that previously omitted its provider, use `GitHubDeliveryCollector`.
Annotate a list that accumulates different providers as `list[CollectorDeclaration]`.

Pass the declared object when connecting blocks, linking a child diagram, or
selecting a forge. Use `ManifestRef`, `DiagramRef`, or `ForgeRef` for forward
references. In query keywords, use Python field names such as `metric_tools`
and enum members such as `DeploymentTarget.terraform`. Use `where=` for filters
assembled from external data. Run `scryr check` against the migrated entrypoint.

## Connections

Declare connections on the component that initiates the interaction. Both
blocks must be included in the diagram. Omit `kind` or use a bare manifest
reference to declare an undirected connection.

```python
from scryr import Connection, ConnectionType, Manifest

queue = Manifest(title="Orders queue")
worker = Manifest(
    title="Order worker",
    connections=[
        Connection(
            target=queue,
            kind=ConnectionType.pulls_from,
            description="Receives new orders and acknowledges **successful** processing.",
        ),
    ],
)
```

Use `ManifestRef(identifier="orders-queue")` to reference a block declared later
as `Manifest(title="Orders queue", identifier="orders-queue")`. Hover over a
connection in Map to see its type and Markdown description. Pulses follow the
direction indicated below. Links on an active collector's block pulse more
prominently while it runs.

Use `ConnectionType.contains_diagram` to open a more detailed diagram from a
block. Pass the published `Diagram` as the target. For a forward reference, use
`DiagramRef(identifier="orders_detail")` with the diagram's exported variable
name. Map shows an **Open** link on the block and a return control in the child
diagram.

```python
from scryr import Connection, ConnectionType, Diagram, Manifest

api = Manifest(title="Orders API")
orders_detail = Diagram(title="Orders Internals", manifests=[api])

orders = Manifest(
    title="Orders",
    connections=[Connection(target=orders_detail, kind=ConnectionType.contains_diagram)],
)
overview = Diagram(title="System Overview", manifests=[orders])
```

| Type | Use | Pulse direction |
| --- | --- | --- |
| `calls` | API or RPC call | Toward target |
| `depends_on` | Build or runtime dependency | Toward target |
| `pulls_from` | Polling, fetching, or reading data | From target |
| `pushes_to` | Writing data or sending a webhook | Toward target |
| `publishes_to` | Publishing events to a topic or queue | Toward target |
| `subscribes_to` | Receiving events from a topic or stream | From target |
| `replicates_to` | Copying state to a replica | Toward target |
| `syncs_with` | Two-way synchronization | Both directions |

Pass a declared forge directly in `Manifest(forges=[project_forge])`. For a forge
declared later, use `ForgeRef(identifier="Project tools")` with its declared identifier.
The SDK writes these references as strings in JSON and restores their typed
forms with `Manifest.model_validate_json(...)`.

## Diagram queries

Select blocks with typed keyword filters. For example, this diagram includes
TypeScript services owned by Product:

```python
from scryr import Diagram, ManifestQuery, ProgrammingLanguage

product = Diagram(
    title="Product services",
    query=ManifestQuery(owners="Product", languages=ProgrammingLanguage.typescript),
)
```

Use `ManifestQuery(where=filters)` when the field paths come from external data.

## Deployment environments

Keep an `index.scry` in each deployment checkout or directory. Use the same
diagram variable names across the versions so Map can compare them. Set
`SCRYR_DEPLOYMENT` to `local`, `dev`, `staging`, `qa`, or `prod` when publishing and
collecting data for that version.

```sh
SCRYR_DEPLOYMENT=staging scryr push --manifest-dir deployments/staging
SCRYR_DEPLOYMENT=staging scryr collect api-tests --manifest-dir deployments/staging
```

Pass `current_environment()` to any typed factory that needs deployment-specific
card content or collector settings.

```python
from scryr import Diagram, Environment, JUnitCollector, Manifest, current_environment


def api_manifest(environment: Environment) -> Manifest:
    return Manifest(
        identifier="orders-api",
        title="Orders API",
        description=f"Orders API in {environment}",
        collectors=[
            JUnitCollector(identifier="api-tests", report_path=f"reports/{environment}/junit.xml")
        ],
    )


api = api_manifest(current_environment())
orders = Diagram(title="Orders", manifests=[api])
```

Scryr scopes report history and child diagrams to each deployment. Local uses
the service IDs declared in the manifest so the default workstation runner can
control them. Other deployments scope Runtime IDs too. Start their runner with
the matching `SCRYR_DEPLOYMENT`.
Unscoped executions keep existing diagram, service, and report identities and
`current_environment()` returns `Environment.DEV`. Python callers can supply an
explicit deployment with `run_manifest_file(path, environment=Environment.QA)`.

## Card types

Use `Manifest.card_types` to choose which cards appear on a block. The Map displays
`INFO`, `HEALTH` (Tests), `VULNERABILITIES`, `SETTING`, `RUNTIME` and `METRICS`.
Child Diagrams comes from `contains_diagram` connections. `SECRETS` is an existing alias for
`SETTING`. Omit the field to infer cards from the manifest's existing
configuration. Use an empty list to hide selectable cards for the block. Collectors
continue to use their declared settings when their cards are hidden.

```python
from scryr import CardType, HealthCollector, Manifest, SecretPresenceCollector, SecretRequirement

api = Manifest(
    title="Customer API",
    identifier="customer-api",
    card_types=[CardType.INFO, CardType.HEALTH, CardType.SECRETS],
    secrets=[SecretRequirement(identifier="DATABASE_PASSWORD", environment="staging")],
    collectors=[
        HealthCollector(identifier="api-checks", report_path="reports/checks.json"),
        SecretPresenceCollector(identifier="api-secrets"),
    ],
)
```

Use a stable manifest `identifier` for evidence. Info reads the block's `Info` section and
related diagrams. Tests groups checks and JUnit reports. k6 results appear on
Metrics when enabled and Tests otherwise.
Vulnerabilities groups Trivy, SARIF, CycloneDX, SPDX, and GitHub findings by collector. GitHub delivery snapshots remain available through collection. The Map hides
the legacy Artifacts and Deployments cards.

Run lint, type checks, and tests in CI and write a health report next to the
entrypoint using the declared relative path. The normalized report format is
`{"checks":[{"name":"ruff","category":"lint","status":"passed"}]}`. Categories
are `lint`, `type-check`, and `test`. Statuses are `passed`, `failed`, and
`skipped`. Import it with `scryr collect api-checks` when CI sets
`GITHUB_SHA` to the checked revision. Otherwise pass the full checked revision
with `--git-commit-sha`.

Run `scryr collect api-secrets --environment staging` in the environment where
the required variables are expected. A single collector serves the declared
environments. Each run checks the selected environment and records names,
environment, availability, and observation time. Declare references as names
in `index.scry` and supply values through the runner's secret configuration.

### Runtime card

```python
from scryr import CardType, LocalService, Manifest

application = Manifest(
    title="Customer application",
    card_types=[CardType.INFO, CardType.RUNTIME],
    local_services=[
        LocalService(
            id="customer-api",
            title="Customer API",
            start=["mise", "run", "api"],
            health="http://127.0.0.1:8080/ready",
            service_port=8000,
        ),
    ],
)
```

`local_services` declares the foreground commands and loopback readiness checks for
the Runtime card. Use HTTP for readiness endpoints or a TCP URL with an explicit
port for services such as `tcp://127.0.0.1:5432`. The port in `health` is the host port and `service_port`
defaults to that port for services without a separate mapping. If `card_types`
is omitted, Scryr infers the Runtime card from this list. The local runner
loads commands from a trusted local `index.scry` and accepts service IDs from
Map. Use command arguments that are safe to include in a diagram.

### Setting card

Declare one `settings` collector per layer. Give each layer a collector identifier.
Each collector imports a projected JSON file. Explicitly map public source keys
to the environment variable names they represent. Map a name to itself to keep
it as-is. Settings collectors require a stable manifest `identifier`.

```python
from scryr import Manifest, SecretRequirement, SettingsCollector

api = Manifest(
    title="API",
    identifier="api",
    secrets=[SecretRequirement(identifier="API_TOKEN", environment="local")],
    collectors=[
        SettingsCollector(
            identifier="api-compose",
            report_path="reports/compose.json",
            public_env_vars={"PORT": "PORT"},
        ),
        SettingsCollector(
            identifier="api-mise",
            report_path="reports/mise.json",
            public_env_vars={"HTTP_PORT": "PORT"},
        ),
    ],
)
```

For a Compose service named `api` and a mise config defining `HTTP_PORT`, use
the source CLIs to produce one report per layer. These examples project the
public keys before writing the files.

```bash
set -o pipefail
mkdir -p reports
docker compose config --format json |
  jq -e '.services.api | select(. != null) | {environment: "local",
    variables: ((.environment // {}) | with_entries(select(.key == "PORT" and (.value | type) == "string")))}'   > reports/compose.json
mise env --json |
  jq '{environment: "local", variables: with_entries(select(.key == "HTTP_PORT"))}'   > reports/mise.json
scryr collect api-compose
scryr collect api-mise
```

A report contains the target `environment`, optional string-valued `variables`,
and optional `secrets` as an array of variable names. Project only intended
public values, and report secret-backed variable references by name. Put every
known secret in the block's secret declarations for that environment even when
another layer supplies it. The CLI drops unlisted variables and values for
known secrets before upload. The server groups public values within the same
block and environment, applies the configured name mappings, and hides values
for variable names reported as secret in that environment. Each source value
remains visible, including differences between layers.

### Multiple JUnit reports on a Tests card

Define one JUnit collector per report in `index.scry`. The block's **Tests**
card charts the reports together. Each collector's `title` is displayed in the
chart and defaults to its `identifier`. Use your project's test
runner to write JUnit XML to each declared path, relative to `index.scry`.

```python
from scryr import JUnitCollector, Manifest

store = Manifest(
    title="Storefront",
    identifier="storefront",
    collectors=[
        JUnitCollector(
            identifier="store-unit",
            title="Unit Tests",
            report_path="reports/unit.xml",
        ),
        JUnitCollector(
            identifier="store-browser",
            title="Playwright",
            report_path="reports/browser.xml",
        ),
    ],
)
```

Push the diagram and collect the reports with the same full Git revision.
Run the collection steps even if the tests fail so the card shows the failures.

```sh
revision="$(git rev-parse HEAD)"
scryr push --git-commit-sha "$revision"
scryr collect store-unit --git-commit-sha "$revision"
scryr collect store-browser --git-commit-sha "$revision"
```

The card shows results for the diagram's commit. Enlarge it to inspect
individual tests and durations. To adapt this example, change
the manifest identifier, collector identifiers, titles, and report paths. Existing manifests
with a single `verification=JUnitVerification(...)` and one JUnit collector
continue to work. When adding a second suite, move the original report path
into its collector and remove the top-level `verification` declaration.

## Info fields

Enum fields are typed lists and default to empty. `deployments` combines hosting
choices and infrastructure-as-code tools; `metric_tools` combines monitoring,
tracing, and log aggregation without duplicate tools. `owners` is a single string.

```python
from scryr import Info, Link
from scryr.types import DeploymentTarget, Markdown, MetricTool, ProgrammingLanguage, WebFramework

info = Info(
    description=Markdown("**Customer API** and background processing."),
    languages=[ProgrammingLanguage.python, ProgrammingLanguage.sql],
    frameworks=[WebFramework.fastapi],
    deployments=[DeploymentTarget.ec2, DeploymentTarget.terraform],
    metric_tools=[MetricTool.prometheus, MetricTool.jaeger, MetricTool.loki],
    owners="Platform engineering",
    docs=[Link(title="API guide", http_url="https://docs.example.com/api")],
    website=[Link(title="Customer portal", http_url="https://example.com")],
)
```

Migrate `language` to `languages=[...]`, and combine `deployment` and `iac_tool`
into `deployments=[...]`. Combine `monitoring`, `tracing`, and `log_aggregation`
into `metric_tools=[...]`; omit old `none` values and use `MetricTool.sumo_logic`
for Sumo Logic. Rename `owner_team` to `owners` and remove `auth_type`.
The old constructor fields are rejected. Update stored editable Python sources
before rerunning them; the server can still display older stored JSON diagrams.
JSON uses `metricTools`; the other new names match the Python names.

## GitHub Builds & releases

Declare a named local collector on the same manifest as its delivery source:

```python
from scryr import GitHubDeliveryCollector, Manifest

payments = Manifest(
    title="Payments API",
    identifier="payments-api",
    delivery=payments_delivery,  # GitHubDelivery with your workflow and environments
    collectors=[
        GitHubDeliveryCollector(
            identifier="payments-builds", every_seconds=900, token_env="PAYMENTS_GH_TOKEN"
        ),
    ],
)
```

Run
`scryr collect payments-builds` for one snapshot, or `scryr collect --watch`
for local interval collection. Omit `token_env` to use normal GitHub CLI
authentication. Omit `every_seconds` to collect only on demand.

Add `delivery=GitHubDelivery(...)` and a stable `identifier` to a Manifest to
configure delivery collection. Import the typed configuration models from
`scryr.delivery`. See `../tests/samples/github_delivery/index.scry` for a complete
example, including typed delivery tasks and a pinned GitHub CLI tool. Replace its example
repository and workflow selectors before collecting.

The definition selects the repository, build workflow, artifact names, release
filters, deployment environments, evidence workflows and rollback policy.
`GitHubDelivery.tasks` owns `collect` (`DeliveryTask`) and `verify`
(`DeliveryVerificationTask`) definitions through `DeliveryTasks`. Their typed
fields control collection limits and attestation verification; there are no shell
commands or duplicated manifest selectors in the task definitions. Forge only
installs the tools. `DeliveryReportSchema` names the supported evidence formats.
Constructing or editing it never contacts GitHub. Authenticate `gh` outside the
manifest, then collect with:

```sh
scryr collect payments-builds --dry-run
scryr collect payments-builds
```

The first command previews the normalized observation; the second persists it
to the configured Scryr endpoint. GitHub provides build runs, jobs, artifact
inventory, releases and deployment records. The snapshot keeps reported deployment
success separate from observed runtime state. Missing runtime and compatibility
evidence remains unknown. GitHub CLI is open source; the data service is GitHub.

Use `--task verify` to run the configured verification task and download
release assets and verify their content digests and build-workflow attestations.
Without verification, collected native artifacts have unknown provenance.
Omitting `--task` selects `collect`. Existing definitions without `tasks` default
to a limit of 20, with verification disabled for `collect` and enabled for `verify`.
`--limit` and `--verify-attestations` remain explicit command-line overrides.

For explicit source-to-artifact-to-deployment relationships, create a
`DeliveryLink` and include its JSON under `payload.scryr` when creating the GitHub
deployment. Omit `deployment_id` using `model_dump(mode="json", exclude_none=True)`;
GitHub assigns the ID and the collector binds the payload to its enclosing
deployment. Supply the actual build run/attempt, source revision, deployed
content digest and configuration revision. A run's head commit or an Actions
archive digest must not be substituted for the contained artifact's identity.

For runtime and compatibility evidence, workflows can construct
`DeliveryRuntimeEvidence` and `DeliveryCompatibilityEvidence` from actual probe
and test results, write `model_dump_json()` to `report.json`, and upload that file
as the configured Actions artifact. Report schemas are `scryr.runtime.v1` and
`scryr.compatibility.v1`; timestamps require time zones. Runtime reports carry
the observed digest distribution and schema/configuration identities.
Compatibility reports bind a candidate digest to the exact schema/configuration
tested and a versioned test suite. Set `candidate_configuration_revision` when
the rollback would restore a different configuration; omitting it only qualifies
when the candidate and current configuration are identical. These are observations, not fields to hardcode
in `index.scry`.

Rollback eligibility is derived from configured requirements and matching
evidence; it is not a guarantee that rollback is safe. Provenance remains unknown
unless verified, and reproducibility is not inferred from successful builds.
Collectors read evidence from their configured sources.

## Metrics card

Use `MetricsCollector.http` to display live p95 latency, request rate, and
server error rate from OpenTelemetry HTTP server metrics translated by
Prometheus. The collector's endpoint is the base URL of a Prometheus-compatible
server. The job label must match the ingested series.

```python
from scryr import Manifest, MetricsCollector, PrometheusSource

checkout = Manifest(
    title="Checkout API",
    identifier="checkout-api",
    collectors=[
        MetricsCollector.http(
            identifier="checkout-live",
            source=PrometheusSource(endpoint="http://127.0.0.1:9090"),
            environment="staging",
            job="checkout",
        ),
    ],
)
```

Run `scryr collect checkout-live` on a machine with access to the query server.
For custom tiles use `MetricsCollector` with a list of `MetricQuery` models.
Each PromQL expression must return a single series. Set the unit and an optional
`UpperLimit` per query. Configure the lookback and sampling step in seconds.
The defaults are a 30-minute window and 60-second steps. Use `token_env` on
`PrometheusSource` to reference a bearer token by environment variable name.
For continuous collection, set `every_seconds` and use `scryr collect --watch`.

### k6 load-test evidence

Declare a local k6 summary on the block that owns the tested workflow. Select
`CardType.METRICS` to display it on a Metrics card, or add a live metrics
collector to infer the Metrics card automatically.

```python
from scryr import CardType, K6Collector, K6Performance, Manifest

checkout = Manifest(
    title="Checkout API",
    identifier="checkout-api",
    card_types=[CardType.INFO, CardType.METRICS],
    performance=K6Performance(
        report_path="results/checkout-performance.json",
        scenario="Checkout",
        environment="staging",
    ),
    collectors=[K6Collector(identifier="checkout-performance")],
)
```

The report path is relative to the manifest entrypoint. The scenario and
environment describe the test represented by that file. A Performance
configuration requires a stable manifest ID and exactly one named k6 collector.
See the [CLI reference](../../crystal/crystal-cli/README.md#performance-evidence-k6)
for report creation and collection.
