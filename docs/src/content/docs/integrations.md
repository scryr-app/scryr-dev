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

Save this as `index.scry` and replace the example URLs with your own. Run `scryr check`, then `scryr serve` and open the API’s Info card.

```python
from scryr import Diagram, Info, Link, Manifest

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
architecture = Diagram(title="Northwind Commerce", manifests=[api])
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

The [Forge guide](/forge/#inspect-the-outputs) shows how to add a toolchain to the API and preview the three generated files. A manifest with only Info links has no Forge to export.
