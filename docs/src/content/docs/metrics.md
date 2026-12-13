---
title: Metrics
description: Plot observed catalog traffic from a Prometheus-compatible backend.
---

First confirm that your monitoring backend has data. This example expects `http_requests_total` with a `job="catalog"` label. Try the expression in your backend and adjust the name and labels to match your instrumentation.

```python
from scryr import Diagram, Manifest, MetricQuery, MetricsCollector, PrometheusSource

api = Manifest(
    identifier="northwind-commerce/api",
    title="Catalog API",
    collectors=[
        MetricsCollector(
            identifier="catalog-traffic",
            source=PrometheusSource(endpoint="http://127.0.0.1:9090"),
            environment="local",
            every_seconds=60,
            window_seconds=900,
            step_seconds=15,
            queries=[
                MetricQuery(
                    identifier="Request rate",
                    expression='sum(rate(http_requests_total{job="catalog"}[5m]))',
                    unit="{request}/s",
                ),
            ],
        ),
    ],
)
architecture = Diagram(title="Northwind Commerce", manifests=[api])
```

Save as `index.scry` and run from a machine that can reach both Prometheus and the Scryr server.

```sh
scryr format
scryr push
scryr collect catalog-traffic --dry-run
scryr collect catalog-traffic --watch
```

The **Metrics** card refreshes from a 15-minute window sampled every 15 seconds. The collector repeats every minute. Stop the watcher with Ctrl+C.

## Read a gap in the chart

Check the query status first. A failed query or a missing series is different from an observed zero. Check the job label, recent traffic and whether the backend has enough samples to calculate a rate. Scryr appends `/api/v1/query_range` to the base URL. For bearer authentication, set `token_env` on the source to the name of a variable available to the collector.

Already exporting standard OpenTelemetry HTTP histograms? Use `MetricsCollector.http` with `identifier`, `source`, `environment` and `job` for p95 latency, request rate and server error rate.
