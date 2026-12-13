---
title: Connections and relationships
description: Describe the direction and purpose of each dependency.
---

Read a connection from the declaring block to its target. In the [quick start](/getting-started/), the API initiates a read even though the database sends rows back.

Import `ConnectionType` from `scryr` and replace the API’s `connections` argument with this list.

```python
connections=[
    Connection(
        target=database,
        kind=ConnectionType.pulls_from,
        description="Reads product names and prices for the catalog.",
    ),
],
```

Hover over the line to read the description. Animated activity can reflect collector updates. A pulse alone tells you nothing about the number of requests.

## Choose a relationship

| Use | When the declaring block… |
| --- | --- |
| `calls` | Invokes an API |
| `pulls_from` or `pushes_to` | Reads or writes data |
| `publishes_to` or `subscribes_to` | Produces or consumes messages |
| `replicates_to` or `syncs_with` | Copies data or synchronizes state |
| `depends_on` | Needs a component, but the mechanism is unspecified |
| `contains_diagram` | Opens a [child diagram](/child-diagrams/) |

A plain `Connection(target=database)` works when the kind is unknown. For a later declaration, import `ManifestRef` and use `Connection(target=ManifestRef(identifier="data/products"))`. Give the database that exact identifier.
