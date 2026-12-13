---
title: Collectors, reports and cards
description: Follow a test result from a file on disk to a block on the Map.
---

The catalog API has a failing test. How does that failure get onto the diagram?

1. **Declare a collector.** A `JUnitCollector` on the API names the suite and tells Scryr where to find the XML.
2. **Produce a report.** Your test runner writes the file. `scryr collect api-tests` reads it and sends a timestamped observation to the same server as the diagram.
3. **Open a card.** The **Tests** card brings the API’s suites together. Expand it to find the failure.

[Try this with a sample failure →](/tests/)

## Choose what to show

Omit `card_types` to let Scryr infer cards from the block. To limit a configured API to Info and Tests, import `CardType` and pass `card_types=[CardType.INFO, CardType.HEALTH]` to `Manifest`. An empty list hides the selectable cards while declared collectors can still run. [Child Diagrams](/child-diagrams/) comes from connections.

| Map label | Python member | Source |
| --- | --- | --- |
| Info | `INFO` | Metadata and links in the manifest |
| [Tests](/tests/) | `HEALTH` | JUnit and checks |
| [Vulnerabilities](/vulnerabilities/) | `VULNERABILITIES` | Scanners and GitHub alerts |
| [Setting](/settings/) | `SETTING` | Configuration layers and declared secret names |
| [Metrics](/metrics/) | `METRICS` | Prometheus range queries |
| [Runtime](/runtime/) | `RUNTIME` | Local services and their runner |

A k6 summary appears under **Metrics** when that card is enabled. Otherwise look under **Tests**.

## Keep evidence attached to the right service

Use a stable block `identifier` across renames. Give each collector a distinct identifier and reuse it across runs of the same suite. Resolve report paths relative to the entrypoint. When testing a commit, use its full SHA for both push and collection. An older upload can still exist while the current diagram has no matching results.

`scryr serve --watch` reloads source edits. `scryr collect --watch` runs collectors with an `every_seconds` schedule. For a CI test suite, collect once when the job finishes, including on failure.
