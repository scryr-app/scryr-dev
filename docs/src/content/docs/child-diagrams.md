---
title: Child diagrams
description: Move from a service to its internal components and back.
---

Keep the parent diagram small. Give the catalog API a separate view for the handler and the product lookup. Try this complete `index.scry` in a fresh folder.

```python
from scryr import Connection, ConnectionType, Diagram, Manifest

products = Manifest(title="Product lookup")
handler = Manifest(
    title="Catalog endpoint",
    connections=[Connection(target=products, kind=ConnectionType.calls)],
)
catalog = Diagram(title="Catalog internals", manifests=[handler, products])

api = Manifest(
    identifier="northwind-commerce/api",
    title="Catalog API",
    connections=[Connection(target=catalog, kind=ConnectionType.contains_diagram)],
)
architecture = Diagram(title="Northwind Commerce", manifests=[api])
```

Run `scryr serve --watch` and open **Child Diagrams** on **Catalog API**. Select **Catalog internals**, follow the call to **Product lookup**, then use the return control to go back to the API.

Child diagrams are reached through their parent’s card. They stay out of the top-level diagram picker. To offer another view, add a second `contains_diagram` connection to the same block. Use a regular [connection](/connections/) for calls between services.
