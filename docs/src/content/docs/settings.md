---
title: Settings and secrets
description: Compare public configuration across layers and check secret availability without uploading values.
---

The catalog API listens on a different port in Compose than in your developer shell. Open **Setting** to compare the values each source supplied. Keep the source identifiers distinct and map both keys to the same variable.

```python
from scryr import (
    Diagram,
    Manifest,
    SecretPresenceCollector,
    SecretRequirement,
    SettingsCollector,
)

api = Manifest(
    identifier="northwind-commerce/api",
    title="Catalog API",
    secrets=[SecretRequirement(identifier="DATABASE_URL", environment="local")],
    collectors=[
        SettingsCollector(
            identifier="api-compose",
            report_path="reports/compose.json",
            public_env_vars={"PORT": "PORT"},
        ),
        SettingsCollector(
            identifier="api-shell",
            report_path="reports/shell.json",
            public_env_vars={"HTTP_PORT": "PORT"},
        ),
        SecretPresenceCollector(identifier="api-secrets"),
    ],
)
architecture = Diagram(title="Northwind Commerce", manifests=[api])
```

## Compare two sample layers

Save the example as `index.scry` in a fresh folder. With the [local server](/cli/#serve-locally) running, try these fixture reports.

```sh
mkdir -p reports
echo '{"environment":"local","variables":{"PORT":"8001"}}' > reports/compose.json
echo '{"environment":"local","variables":{"HTTP_PORT":"8080"}}' > reports/shell.json
scryr format
scryr push
scryr collect api-compose
scryr collect api-shell
```

Find **PORT** in the **Setting** card. Both sources should appear. Check your application’s startup rules to decide which value wins.

## Check a secret by name

Run in the trusted job that receives the variable.

```sh
scryr collect api-secrets --environment local --dry-run
scryr collect api-secrets --environment local
```

An empty or unset variable counts as missing. The report records presence in that runner at that time. It cannot establish that the database accepts the credential.

Only write explicitly public values into layer reports. Declare secret names for every relevant environment. Keep raw environment dumps, credentials and private files outside the uploaded manifest directory.
