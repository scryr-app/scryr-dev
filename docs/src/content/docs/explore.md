---
title: Explore the Map
description: Follow a request from the catalog API to its database and inspect the evidence behind each block.
---

Open the [quick start](/getting-started/) in Scryr. The guides use a small version of [Northwind Commerce](https://github.com/scryr-app/ex-northwind-commerce). Start with one question. **Where does the catalog API get its products?**

1. Find **Catalog API** and open **Info**. Check the description, owner and stack. These come from `index.scry`.
2. Follow the line to **Postgres**. Hover over the line to inspect the relationship. [Add a description](/connections/) to explain which data crosses it.
3. Change the API title in your file and save. With `scryr serve --watch` running, the diagram updates after validation. Keep the identifier stable so reports stay associated with the service.

## What can I learn from a block?

| Question | Where to look |
| --- | --- |
| What happens inside this API? | [Child Diagrams](/child-diagrams/) |
| Did the catalog tests pass for this commit? | [Tests](/tests/) |
| Which packages did the scanner flag? | [Vulnerabilities](/vulnerabilities/) |
| Where did a setting come from? | [Setting](/settings/) |
| Is the service responding locally? | [Runtime](/runtime/) |
| What did the monitoring system observe? | [Metrics](/metrics/) |

The first diagram only includes the information you declared. Add [one JUnit report](/tests/) to see how a block changes when a test fails. If you already have several deployments, [compare their diagrams](/environments/) side by side.
