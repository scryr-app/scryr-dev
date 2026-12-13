---
title: Vulnerabilities
description: Attach scanner results to the catalog API and compare sources.
---

Start from the [Tests example](/tests/). Add `TrivyCollector` and `SARIFCollector` to the imports from `scryr`, then append these two entries inside `collectors=[...]`.

```python
TrivyCollector(identifier="api-dependencies", report_path="reports/trivy.json"),
SARIFCollector(identifier="api-image", report_path="reports/image.sarif"),
```

Have your existing jobs write Trivy JSON for the API dependencies and SARIF for its image. Use only the entry you need if you have a single report. Scryr imports the files produced by your scanners.

```sh
scryr format
revision="$(git rev-parse HEAD)"
scryr push --git-commit-sha "$revision"
scryr collect api-dependencies --git-commit-sha "$revision"
scryr collect api-image --git-commit-sha "$revision"
```

Use the commit that actually produced the inputs. Open **Vulnerabilities** and check the source and scanned revision before comparing counts. Expand a finding to see the package, severity and available fix. Two tools may flag the same package. Keep their results separate when deciding how many issues need attention.

## Other sources

`CycloneDXCollector` and `SPDXCollector` accept supported findings from their respective formats. An inventory alone cannot establish that a package has no vulnerabilities. `GitHubVulnerabilitiesCollector` reads repository alerts at collection time. That snapshot has no scanned commit. See [supported inputs and authentication](https://github.com/scryr-app/scryr-dev/blob/main/crystal/crystal-cli/README.md#vulnerabilities).
