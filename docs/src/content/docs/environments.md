---
title: Compare environments
description: Use one manifest to compare deployment variants side by side.
---

Suppose staging uses a cache and development reads directly from Postgres. Keep the public diagram variable the same across executions so Scryr can pair the two views.

```python
from scryr import Connection, Diagram, Environment, Manifest, current_environment

database = Manifest(title="Postgres")
cache = Manifest(title="Catalog cache", connections=[Connection(target=database)])
_staging = current_environment() is Environment.STAGING
api = Manifest(
    identifier="northwind-commerce/api",
    title="Catalog API",
    connections=[Connection(target=cache if _staging else database)],
)
architecture = Diagram(
    title="Northwind Commerce",
    manifests=[api, cache, database] if _staging else [api, database],
)
```

Save it as `index.scry`. Start `scryr serve --server-only` in one terminal. In another, run these commands from the same folder.

```sh
scryr format
SCRYR_DEPLOYMENT=dev scryr push
SCRYR_DEPLOYMENT=staging scryr push
```

Open [the local Map](http://127.0.0.1:8000/), select the development diagram, choose **Compare environments** and select **Staging**. Look for the extra hop through **Catalog cache**. If no alternative appears, check that both uploads used the same endpoint, organization and diagram variable.

## Keep reports with their deployment

`SCRYR_DEPLOYMENT` accepts `local`, `dev`, `staging`, `qa` and `prod`. Without it, `current_environment()` returns `Environment.DEV` and existing unscoped identities are preserved. Use the same selection for push and collection to keep reports and child links scoped to each environment.

Select **Local** to control services registered with the default workstation runner. Local keeps the service IDs declared in the manifest. For the other environments, start the runner with the matching `SCRYR_DEPLOYMENT` to register their scoped service IDs.

```sh
SCRYR_DEPLOYMENT=staging scryr collect api-tests
```

This last command assumes the [test collector](/tests/) is configured. The `--environment` option for [secret checks](/settings/) selects a set of names independently.
