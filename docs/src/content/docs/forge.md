---
title: Forge and developer tooling
description: Generate tool versions, service configuration and a devcontainer from a shared declaration.
---

The catalog API needs Python and Postgres. Declare those versions in a public `Forge` and reference it from the component that uses them.

```python
from scryr import Diagram, Forge, Manifest

local = Forge(
    identifier="Catalog development",
    tools={"python": "3.14", "postgres": "17"},
    tasks={"test": "pytest --junitxml=test-results/junit.xml"},
)
api = Manifest(title="Catalog API", identifier="northwind-commerce/api", forges=[local])
architecture = Diagram(title="Northwind Commerce", manifests=[api])
```

## Inspect the outputs

Save the example as `index.scry`. Run the commands below to print each file for review before replacing any existing project configuration.

```sh
scryr check
scryr export mise --forge "Catalog development"
scryr export compose --forge "Catalog development"
scryr export devcontainer --forge "Catalog development"
```

- **mise** includes tool versions and tasks. Install your project dependencies, including pytest, before running the test task.
- **Compose** uses supported service tools such as Postgres. The example publishes port 5432 and uses local development credentials. Review both before starting the service.
- **Devcontainer** describes a development workspace for compatible editors.

Use `--forge` to select a declaration by variable or identifier when you have several. Reuse `local` in other components that share the same toolchain.

Add the [JUnit collector](/tests/) to the API to import the test task’s output. For types you can use in another application, [generate code from JSON Schema](/code-generation/).
