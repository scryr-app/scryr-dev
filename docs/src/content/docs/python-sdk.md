---
title: Python SDK reference
description: Choose a typed declaration, resolve a reference and inspect the schema used by your CLI.
---

A [Scry file](/manifests/) runs as Python. The CLI supplies the `scryr` package by default. Use [project mode](/manifests/#python-project-mode) when your manifest needs a locked dependency set.

## Public declarations

| Import from `scryr` | Purpose |
| --- | --- |
| `Manifest` | Define a component with a display `title` and a stable `identifier` for reports |
| `Info`, `Link` | Describe ownership, technologies and [named links](/integrations/#source-and-documentation-links) |
| `Connection`, `ConnectionType` | Describe a [relationship](/connections/) to a block or diagram |
| `Diagram`, `ManifestQuery` | Select blocks explicitly or by typed fields |
| `Environment`, `current_environment` | Choose [deployment-specific inputs](/environments/) |
| `CardType` | Select [cards](/collectors/) for a block |
| `LocalService` | Describe a [local process](/runtime/) |
| `Forge`, `ForgeTool`, `ForgeTask` | Declare [tools and tasks](/forge/) |

Use public variables for objects that Scryr should discover. Prefix helpers with an underscore. For validated values and enums, use types such as `Url` and `ProgrammingLanguage` from `scryr`.

## Forward references

Pass the declared object directly when it is available. Here the API refers to Postgres before the database is declared. Save this as `index.scry` and run `scryr check` to verify the connection.

```python
from scryr import Connection, Diagram, Manifest, ManifestRef

api = Manifest(
    identifier="northwind-commerce/api",
    title="Catalog API",
    connections=[Connection(target=ManifestRef(identifier="data/products"))],
)
database = Manifest(identifier="data/products", title="Postgres")
architecture = Diagram(title="Northwind Commerce", manifests=[api, database])
```

`ManifestRef` matches the block’s `identifier`. `DiagramRef(identifier="architecture")` matches the public diagram variable. `ForgeRef` matches the Forge’s `identifier`. Changing a display title leaves those references intact.

## Inspect your installed version

Run `scryr inspect types` to see declared and runtime types. Run `scryr inspect schema` for a machine-readable model and [generate client types](/code-generation/) from it. Use `scryr check` to catch unresolved references and invalid combinations that Python syntax alone cannot detect.

For constructor details, see the [SDK source and examples](https://github.com/scryr-app/scryr-dev/tree/main/manifest/scryr).
