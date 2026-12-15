# Working in scryr-dev

Read `CONTRIBUTING.md` before changing code. Run mise commands from the checkout
root. Read the component's `AGENTS.md` before editing that component, even when
your session starts at the root.

## Scryr workflows

- For writing or reviewing Python, including executable `.scry` manifests, read
  [Scryr Python](skills/scryr-python/SKILL.md).
- For GitHub issue references, roadmap updates, labels, or branch naming, read
  [Scryr GitHub issues](skills/scryr-github-issues/SKILL.md). Bare issue numbers
  refer to `scryr-app/scryr-dev`.
- Keep the [Scryr Roadmap](https://github.com/orgs/scryr-app/projects/1/views/3)
  current with `gh project`. For issue-backed work, use `item-list` to find the
  issue in project 1 (owner `scryr-app`) and `item-add` if it is missing.
  Add every new issue. Set open issues to **In progress** when creating an
  issue branch or opening a linked PR, including drafts. Keep that status
  through review. Reserve **Done** for closed issues. After a merge, verify
  issue state and board status together using the GitHub issues skill.
- For implementation, local testing, or example repositories, read
  [Scryr local development](skills/scryr-local-development/SKILL.md). Use the main
  worktree and the user's running `mise run contribute:oss` stack by default.
- For every local OSS startup, restart, or Northwind refresh, follow the
  [Northwind environment setup](skills/scryr-local-development/SKILL.md#populate-or-refresh-northwind-in-oss).
  A Northwind-only sample still requires Local, Dev, Staging, QA, and Prod unless the
  user specifies which environments to set up.
- These Scryr defaults govern checkout selection, branch naming, and local testing
  when using `feature-pr`. Follow explicit task instructions when they differ.

## Checkout safety

- Preserve the user's uncommitted work. Do not reset, stash, move, or overwrite it.
- Do not change global/repository Git configuration or run concurrent Git
  mutations in the same checkout. Keep task work until integration is complete.

## Collaboration and architecture

- Use parallel agents for bounded, independent work when useful. The coordinator
  defines shared contracts first, assigns file ownership, and owns integration.
- `manifest/`: Python SDK and samples; `crystal/`: Rust CLI, core, and server;
  `map/`: React/Three.js UI; `docs/`: Astro documentation.
- Assign a single integration owner for `mise.toml`, dependency lockfiles,
  cross-component contracts, and generated/bundled files. Other agents request
  changes to these through the coordinator.
- For contract changes, use `.agents/skills/scryr-contract-change/SKILL.md`.
- Current development tasks use ports 8000 and 3000; run only one default stack
  at a time. Do not share SQLite files or cloud state between test runs.

Follow the [project CLI guidance](cli.md) when choosing tools, including for GitHub workflows.

## Validation and handoff

- Use existing mise tasks; implementations belong in `mise.toml`.
- Run relevant component checks during implementation. After integrating
  application changes, run `mise run verify`. Automation-only changes use
  `mise run verify:automation`; documentation-only changes use the relevant
  documentation checks.
- `pre-commit` applies broad fixes; run it only in an exclusively owned checkout.
  Builds/checks can regenerate assets. Review the diff and include only intended
  generated changes; never hand-edit generated code.
- Return the branch, changed files, tests and results, and outstanding
  integration issues. Do not merge, publish, or deploy unless requested.
