---
title: Manifest language
description: Model components, connections, diagrams, and developer environments with typed Python.
---

A `.scry` file is Python source loaded through Scryr's manifest importer. It can import ordinary Python modules and sibling `.scry` modules, so normal composition and type checking still apply. Humans can review it as code, and AI agents can generate it without learning a proprietary diagram format.

Because the file executes as Python, it is useful beyond drawing the diagram. Teams can compose reusable declarations, inspect repository or environment data, and model deployment targets such as Kubernetes clusters or Helm releases with normal Python control flow. Keep those scripts deterministic, never put secrets in source, and review agent-generated files before execution.

## Manifest: one component

A public `Manifest` variable defines a block. A diagram chooses which blocks to include. Its core fields are:

- `identifier` identifies the component within an organization.
- `title` is the text shown on the block.
- `icon`: an emoji or short icon string.
- `classification`: the block's architectural role.
- `tags`: useful categories for filtering and queries.
- `connections`: [typed relationships](/connections/) to components or [child diagrams](/child-diagrams/).
- `forges`: developer-environment configurations used by the component.
- `collectors` describes how to gather [reports](/collectors/) for the block.
- `card_types` optionally selects the cards to show.
- `local_services` declares commands and probes for [Runtime](/runtime/).

## Info and links

`Info` describes version, programming languages, frameworks, deployment targets and IaC tools, owners, metric tools, docs, and external links. These fields take lists of enum members — `languages`, `frameworks`, `deployments`, and `metric_tools`. Unspecified lists are empty; authentication is not part of `Info`. `owners` is a single string for now.

## Diagram: one useful point of view

A public `Diagram` selects the blocks a reader should see together. These fragments assume you have declared `web`, `api` and `database`. See the [quick start](/getting-started/) for a complete file.

```python
from scryr import Diagram

system = Diagram(title="System", manifests=[web, api, database])
customer_path = Diagram(title="Customer path", manifests=[web, api])
```

For large systems, use multiple diagrams for system context, customer paths, operability, or ownership boundaries.

Set a [theme](/themes/) per diagram or use [deployment variants](/environments/) to compare the same view across environments.

## Query-selected diagrams

Use `ManifestQuery` to select components by typed fields instead of maintaining a long list.

```python
from scryr import Diagram, ManifestQuery
from scryr.types import ProgrammingLanguage

python_services = Diagram(
    title="Python services",
    query=ManifestQuery(languages=ProgrammingLanguage.python),
)
```

A diagram accepts either `manifests=[...]` or `query=...`, never both.

## Stable identity

Set `identifier` on components that need a durable identity.

```python
catalog = Manifest(identifier="services/catalog-api", title="Catalog API")
```

Keep the identifier stable when editing the title. Use repository-relative, organization-scoped values with letters, digits, dots, underscores, colons, slashes, or hyphens. A forward connection can use `ManifestRef(identifier="services/catalog-api")`.

## Collector identifiers and titles

Use a stable `identifier` to select a collector. A JUnit collector's optional `title` is displayed on the Tests card.

```python
from scryr import JUnitCollector

api_tests = JUnitCollector(
    identifier="api-tests",
    title="API tests",
    report_path="test-results/junit.xml",
)
```

Add `collectors=[api_tests]` to the API. [Generate and upload a report](/tests/) using the same Git revision as the diagram. The [card guide](/collectors/) explains how to select visible cards and combine sources.

## Split a large repository

The entrypoint can import local `.scry` and `.py` modules:

```python
from services.catalog import catalog_api
from services.checkout import checkout_api

commerce = Diagram(title="Commerce", manifests=[catalog_api, checkout_api])
```

Scryr's formatter, linter, and type checker follow reachable local imports. Public imported Scryr objects can also be exports, so unused-import warnings are suppressed for this workflow.

## Forge: generate project tooling

A public `Forge` groups tools, environment variables, tasks, settings and plugins. [Attach a Forge to the catalog API](/forge/) to share a toolchain with other components.

```python
from scryr import Forge

local = Forge(
    identifier="Developer environment",
    tools={"python": "3.14", "node": "24", "postgres": "17"},
    tasks={
        "install": "uv sync && npm install",
        "dev": "npm run dev",
        "test": "pytest && npm test",
    },
)
```

Export the same declaration into useful project files:

```sh
scryr export mise --forge "Developer environment"
scryr export compose --forge "Developer environment"
scryr export devcontainer --forge "Developer environment"
```

## Python SDK reference

Import public declarations from `scryr`. Use the [SDK reference](/python-sdk/) for provider options and the [CLI](/cli/#inspect) for the exact schema in your installed version. `ManifestRef`, `DiagramRef` and `ForgeRef` let you refer to declarations defined later. Use `Link(title=..., http_url=...)` in both `Info.docs` and `Info.website`. See [named links](/integrations/#source-and-documentation-links).

## Python project mode

The CLI normally uses the embedded SDK. To use a repository's locked Python environment, add an empty `scryr.toml` beside a `pyproject.toml` that depends on `scryr` and an up-to-date `uv.lock`.

```text title="scryr.toml"
# Presence opts this directory into project mode.
```

Scryr then runs `uv sync --no-dev --locked` for that project.
