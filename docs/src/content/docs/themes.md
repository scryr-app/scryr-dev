---
title: Diagram themes
description: Preview a theme in the Map or set a shared default in Python.
---

Open the theme control in the Map dock and select a theme to preview it immediately. To keep the choice in the saved manifest, select **Update index.scry** when available. The label uses your entrypoint’s filename. Review the source change in the editor and carry it into your checkout if you keep the manifest in Git.

## Set a default in code

Replace the diagram declaration in the [quick start](/getting-started/) with the following.

```python
architecture = Diagram(
    title="Northwind Commerce",
    manifests=[api, database],
    theme=Diagram.Theme.INDUSTRIAL_FOREST,
)
```

Each diagram can have its own theme. Omit `theme` for **Luminous Crystal**. The other choices are `SCHOLARLY_GRIMOIRE`, `CELESTIAL_OBSERVATORY`, `PORCELAIN_REVERIE`, `SUNKEN_SANCTUARY` and `VELVET_ORACLE`. Use `Diagram.Theme.LUMINOUS_CRYSTAL` to set the default explicitly.
