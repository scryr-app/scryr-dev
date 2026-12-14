---
title: Local runtime
description: Start, probe and stop trusted development services from a block.
---

Use **Runtime** to check the local process behind the catalog API. The Map gets the service description from the diagram. A separate runner loads commands from a trusted checkout on your machine.

## Declare a service

For the [Northwind checkout](https://github.com/scryr-app/ex-northwind-commerce), install its development prerequisites first. Its API uses the following service. In your own project, import `LocalService` from `scryr` and adapt this argument on the API manifest.

```python
local_services=[
    LocalService(
        id="northwind-api",
        title="Northwind API",
        start=["mise", "run", "metrics:api"],
        health="http://127.0.0.1:8001/health/live",
    ),
],
```

Use a foreground command that works from the manifest directory. The health URL uses the host port. Set `service_port` if a container listens on a different internal port. For a database, a TCP check such as `tcp://127.0.0.1:5432` is enough to check connectivity.

## Connect the local runner

Use a [Scryr development checkout](https://github.com/scryr-app/scryr-dev/blob/main/CONTRIBUTING.md#local-runtime-controls) with contributor setup complete. Start `mise run contribute:oss` there. In another terminal at the same root, register the trusted Northwind checkout.

```sh
SCRYR_LOCAL_RUNTIME_MANIFESTS="$HOME/Github/ex-northwind-commerce/index.scry" \
  mise run contribute:oss:runtime
```

Adjust the path to your checkout. Load the same manifest into that stack with `scryr push` from the example project. Open [the development Map](http://127.0.0.1:3000/), select Northwind Commerce and open **Runtime** on **nwapi**.

- Choose **Probe** to check an existing service, even if you started it elsewhere.
- Choose **Start** for a stopped service. Inspect **Logs** and probe again after startup.
- **Stop** and **Restart** apply only to services the runner started.

Restart the runner after changing declarations. Stopping it also stops its managed processes. If actions are unavailable, check the registered path, deployment and runner port (default `4300`). The standalone `scryr serve` command alone does not start this runner.
