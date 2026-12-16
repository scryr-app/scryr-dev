---
title: Explore Northwind Commerce
description: Open the Northwind API block, zoom into the catalog, and compare evidence across deployments.
---

Load the diagrams from the [Northwind Commerce example repository](https://github.com/scryr-app/ex-northwind-commerce#compare-environments-in-scryr) and select **Northwind Commerce Diagram · Local**. You can also follow the walkthrough below using captures from the running example.

## Start with the storefront request

Find **northwind-web** and follow its connection to **nwapi**. Select **Info** in the dock and click the Info heading on the API block to enlarge the card. It shows the service description, owner, and links to the API source.

![The Northwind Commerce Local Map shows the storefront connected to nwapi, and nwapi connected to Stripe, PostgreSQL, and Redis.](/assets/northwind-overview.webp)

## Open the catalog inside the API

1. Select **Back to diagram**, then choose **Child Diagrams** in the dock. Click the Child Diagrams heading on **nwapi** to see its deployment, checkout, and catalog views.
2. Choose **Enter the Diagram** on **Northwind Catalog Internals**. Use **Zoom In** to bring the **Catalog Endpoint** and **Product Catalog** blocks closer. Follow their connection to see where the endpoint reads products.
3. Choose **Back to Northwind Commerce Diagram** to return to the API and its dependencies.

[![The nwapi Child Diagrams card previews API Deployment, Checkout Internals, and Catalog Internals, each with its own Enter the Diagram button.](/assets/northwind-child-diagrams.webp)](/assets/northwind-child-diagrams.webp)

[![The Catalog Endpoint and Product Catalog blocks connected in the zoomed-in Catalog Internals diagram.](/assets/northwind-catalog.webp)](/assets/northwind-catalog.webp)

## Compare deployments

With the Northwind example's Staging and Prod diagrams and reports loaded, select **Staging** and choose **Compare environments** in the dock. Pick **Prod**. Choose **Tests** in the dock and enlarge the **nwapi** card in Prod. Choose **Add card** and select **nwapi (Staging) — Tests**. Compare the full API suite with the production smoke suite for liveness, catalog, and uptime. If a case fails, expand it and read its output before following the affected service's connections.

[![Five production smoke tests and 36 staging API tests in Scryr’s comparison view.](/assets/northwind-comparison.webp)](/assets/northwind-comparison.webp)

Use [the diagnosis example](/#evidence) to see how the API's Tests, Metrics, and Runtime cards inform the next check. To set up these views in your own repository, see [Compare environments](/environments/) and [Child diagrams](/child-diagrams/).
