---
title: Tests
description: Put a failing JUnit test on the catalog API and inspect its output.
---

Create a fresh subfolder in a Git checkout with at least one commit. Start `scryr serve --server-only` in another terminal if you need a local server. This example uses a small fixture so you can see a failure without breaking your own suite.

## Declare the suite

Save this as `index.scry`.

```python
from scryr import Diagram, JUnitCollector, Manifest

api = Manifest(
    identifier="northwind-commerce/api",
    title="Catalog API",
    collectors=[
        JUnitCollector(
            identifier="api-tests",
            title="Catalog tests",
            report_path="test-results/junit.xml",
        ),
    ],
)
architecture = Diagram(title="Northwind Commerce", manifests=[api])
```

## Supply a result

```sh
mkdir -p test-results
cat > test-results/junit.xml <<'XML'
<testsuite name="catalog" tests="2" failures="1" errors="0" skipped="0" time="0.03">
  <testcase classname="catalog" name="list_products" time="0.01"/>
  <testcase classname="catalog" name="find_product" time="0.02">
    <failure message="Expected product 42">Received an empty list</failure>
  </testcase>
</testsuite>
XML
scryr format
scryr check
revision="$(git rev-parse HEAD)"
scryr push --git-commit-sha "$revision"
scryr collect api-tests --git-commit-sha "$revision" --dry-run
scryr collect api-tests --git-commit-sha "$revision"
```

Open [the local Map](http://127.0.0.1:8000/), choose **Northwind Commerce** and expand **Tests** on **Catalog API**. Look for one pass and one failure. Select `find_product` to inspect the failure. Remove the failure element, set `failures="0"`, and collect again to see the new result.

## Use your own test history

In a Git checkout, have your runner write the XML instead. For pytest, run `pytest --junitxml=test-results/junit.xml`. Arrange for the collection step to run even if pytest exits with a failure.

```sh
revision="$(git rev-parse HEAD)"
scryr push --git-commit-sha "$revision"
scryr collect api-tests --git-commit-sha "$revision"
```

Scryr uses the file modification time as the observation time. The card shows results for the diagram’s revision. To reproduce older results, check out that revision and rerun its suite before pushing and collecting. Keep unit and browser suites separate by adding a second `JUnitCollector` with its own path, identifier and title. Both appear on the same card.

For lint and type checks, use `HealthCollector`. For a load test, use the [k6 example](https://github.com/scryr-app/scryr-dev/blob/main/crystal/crystal-cli/README.md#performance-evidence-k6) and supply the tested commit.
