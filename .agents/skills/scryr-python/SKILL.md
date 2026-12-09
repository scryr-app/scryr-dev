---
name: scryr-python
description: Use when writing, refactoring, or reviewing Python in scryr-dev, including the manifest SDK, executable .scry samples, pytest tests, and Python tooling.
---

# Write Python for Scryr

A `.scry` file is a Python source file with Scryr's standard manifest extension.
Design the public SDK around the `index.scry` that someone using Scryr will
write, read, and maintain.

## Manifest runtime and checks

- Target the latest Python series supported by both the SDK and the CLI.
  The manifest workspace currently requires Python 3.14.x and the CLI asks uv
  for 3.14. Check both version declarations before using newer syntax.
- The CLI keeps its uv-managed interpreter and per-manifest execution state
  under the hidden `.scryr/` directory by default. For manifests that opt into
  project dependencies with `scryr.toml`, uv syncs a dedicated hidden
  `.venv` inside that state directory. The embedded SDK path uses a uv script
  environment with a per-manifest cache.
- Require SDK code and checked-in manifest examples to pass the repository's
  ty type checks, Ruff lint rules, and Ruff formatting checks. Run
  `mise run verify:manifest` from the checkout root. Keep public APIs fully
  annotated and fix diagnostics at their source.

## Design from the manifest author's perspective

- Always use Pydantic v2 typing wherever possible. Reuse the SDK's validated
  types for individual values, such as `Url` and `SemVer`. Model structured
  input with named `BaseModel` classes so authors can discover fields through
  autocomplete and see which field failed validation.
- Use the concrete collector model for each provider. Pass declared objects for
  block, diagram, and forge references, or use the corresponding typed forward
  reference. Use typed query keywords and enum members in client examples.
- Start each public SDK change by writing the `index.scry` a client would
  want to maintain. Use public imports and meaningful keyword arguments.
  Try the simplest useful declaration and one with explicit options before
  settling on the API.
- Expose typed options wherever a manifest author can reasonably choose the
  behavior. Give each option a descriptive name and document its default.
  Preserve the behavior of existing manifests when they omit a new option.
  For example, the MERN sample (`manifest/tests/samples/mern/index.scry`) uses
  `"mongodb": "8"` for a version pin and
  uses `ForgeTool(version="22", postinstall="corepack enable")` when it needs
  control over installation.
- Verify both declarations through the public SDK. Check what each produces,
  including whether the consuming component honors the explicit option.

## Write the implementation

- Check the owning project's `requires-python` before choosing syntax. For the
  manifest workspace, follow `manifest/pyproject.toml` for Ruff settings and
  use its locked uv environment. Ruff formats both Python and `.scry` files
  with double quotes and a 100-character line target.
- Give public functions and methods parameter and return types. Prefer built-in
  generics and unions such as `list[str]` and `BlockID | None`. Reuse domain
  types where callers already use them. Narrow unknown input at the boundary
  before passing it to typed code.
- Use descriptive names and direct control flow. Extract a helper when it names
  a distinct operation or centralizes a rule shared by callers. Use Google-style
  docstrings for public APIs and explain defaults or exceptions that affect
  manifest authors.
- Catch specific exceptions where the caller can recover or where extra context
  helps diagnose a failure. When wrapping an exception, preserve its cause with
  `raise ... from exc`.

## Change the manifest SDK

- Read `manifest/AGENTS.md` and the SDK README. Edit Python source under
  `manifest/scryr/src/scryr/`. Use the public SDK imports in samples so they
  exercise the same API as an external manifest.
- Follow the adjacent Pydantic v2 models for field definitions, defaults,
  validation, and serialization. For a collection that starts empty, use
  `Field(default_factory=list)` or the corresponding factory. Preserve the
  distinction between a required field, a nullable field, and an omitted field.
- When a change affects serialized names, values, or defaults, follow
  `.agents/skills/scryr-contract-change/SKILL.md` and check the emitted payload
  from an existing trusted sample. Refresh bundled files through the repo tasks.

## Verify behavior

- Exercise changed behavior through its public entry point with pytest. For
  validation changes, cover the accepted input and the rejection that matters.
  For importer or serialization changes, run
  `mise run verify:test:integration:manifest` against the trusted samples.
- Run `mise run verify:manifest` from the checkout root for formatting, lint,
  ty, and tests. Its type checks include executable `.scry` files explicitly.
  For changes to tooling outside the manifest workspace, run the owning suite.
