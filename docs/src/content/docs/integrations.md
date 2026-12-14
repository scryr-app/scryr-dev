---
title: Integrations
description: Connect test runners, scanners, monitoring, local services and developer tools.
---

Scryr keeps the architecture declaration in `index.scry`, with links to supporting documentation and exports for developer tooling.

## Connect an existing tool

| Input | What to configure |
| --- | --- |
| JUnit XML, checks or a k6 summary | [Tests and performance evidence](/tests/) |
| Trivy, SARIF, CycloneDX, SPDX or GitHub alerts | [Vulnerability sources](/vulnerabilities/) |
| Compose, mise or CI variables | [Public settings and secret presence](/settings/) |
| Prometheus-compatible backend | [Metrics and refresh intervals](/metrics/) |
| Local service processes | [Runtime runner](/runtime/) |
| GitHub Actions, artifacts and deployments | [Delivery snapshots](https://github.com/scryr-app/scryr-dev/blob/main/crystal/crystal-cli/README.md#github-builds-and-releases) |
| PostHog analytics | [Named queries](/cli/#query-a-provider) |

A GitHub delivery snapshot records what the workflow reported. Check a service probe or metric separately for evidence of runtime behavior. The Map has no dedicated Artifacts or Deployments cards.

## Source and documentation links

Add the canonical repository and useful documentation or operational links to a manifest:

```python
from scryr import Info, Link, Manifest

api = Manifest(
    title="Public API",
    info=Info(
        docs=[Link(title="API guide", http_url="https://docs.acme.test/api")],
        website=[
            Link(title="Source", http_url="https://github.com/acme/api"),
            Link(title="Runbook", http_url="https://ops.acme.test/api"),
        ],
    ),
)
```

These links appear with the block, keeping navigation from architecture to implementation and operations direct.

## GraphQL API

The Map reads blocks, child diagrams and source documents through Scryr's GraphQL API. Local defaults are:

- UI: `http://127.0.0.1:8000/`
- GraphQL: `http://127.0.0.1:8000/graphql`
- WebSocket: `ws://127.0.0.1:8000/graphql`
- Playground: `http://127.0.0.1:8000/playground`
- Liveness: `http://127.0.0.1:8000/health`
- Readiness: `http://127.0.0.1:8000/ready`

## mise, Docker Compose, and devcontainers

Follow the [Forge guide](/forge/) to declare a developer environment. Review each export before redirecting it to a file. These commands overwrite existing files.

```sh
scryr export mise --forge "Developer environment" > mise.toml
scryr export compose --forge "Developer environment" > compose.yaml
scryr export devcontainer --forge "Developer environment" > devcontainer.json
```

The outputs are generated from the same typed declaration that components reference on the diagram.
