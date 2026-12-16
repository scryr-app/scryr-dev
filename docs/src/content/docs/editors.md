---
title: Editor highlighting
description: Treat .scry files as Python in VS Code, Zed, Neovim, JetBrains IDEs, and Ruff.
---

Associate `*.scry` with Python for syntax highlighting. Merge the settings below into your existing configuration. Run [`scryr check`](/cli/#scryr-check) from the project root to validate imports, types and diagram references.

## VS Code

Add a workspace setting:

```json title=".vscode/settings.json"
{
  "files.associations": {
    "*.scry": "python"
  }
}
```

For completions, enable the Python extension and select an interpreter with the Scryr SDK installed. The CLI manages its own Python environment by default.

## Zed

```json title=".zed/settings.json"
{
  "file_types": {
    "Python": ["py", "scry"]
  }
}
```

## Neovim

```lua title="init.lua"
vim.filetype.add({ extension = { scry = "python" } })
```

## JetBrains IDEs

Open **Settings → Editor → File Types → Python**, then add `*.scry` to the registered patterns.

## Ruff

The Scryr CLI already treats `.scry` as Python. To run Ruff directly, add:

```toml title="pyproject.toml"
[tool.ruff]
extension = { scry = "python" }
extend-include = ["*.scry"]
```
