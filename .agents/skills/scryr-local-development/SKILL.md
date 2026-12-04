---
name: scryr-local-development
description: Implement and verify Scryr changes in the main worktree against the user's running OSS development stack. Use for local Scryr implementation, browser or API validation, explicit worktree requests, and sibling example repositories such as ex-northwind-commerce or ex-legacy-crm.
---

# Scryr local development

## Use the main worktree

- Inspect `git worktree list --porcelain` and `git status --short --branch`. Work in the primary Scryr checkout, normally `~/Github/scryr-dev`, even if it is on a feature branch. Create or select a separate worktree only when the user asks for one. Keep the user's changes intact. If switching branches would disturb their work or the running stack, keep working where safe and report the blocker for the branch change.
- Read `CONTRIBUTING.md` and the applicable component's `AGENTS.md`. Run mise from the checkout root. Use the task's issue branch naming and tracking workflow when applicable.

## Test using the running OSS stack

- Use the user's `mise run contribute:oss` stack in their other terminal. Check the UI at `http://127.0.0.1:3000` and server readiness at `http://127.0.0.1:8000/ready`. The API is at `http://127.0.0.1:8000/graphql`. Confirm the stack serves the intended checkout and picked up the change before reporting a live test result. Exercise the changed behavior in the browser, through the API, or with the CLI as appropriate.
- Leave the user's processes running. If the stack is unreachable, serves a different checkout, or fails to reload, diagnose and run the independent checks. Report the live validation gap. Start or restart a stack only when requested. For an explicitly requested separate worktree, use isolated runtime state and check port availability before starting any stack.
- Run relevant component checks and the verification required by `AGENTS.md`. Report those results alongside any live behavior verified.

## Resolve example repositories

| Reference | Local checkout | GitHub repository |
| --- | --- | --- |
| `ex-northwind-commerce`, Northwind | `~/Github/ex-northwind-commerce` | `scryr-app/ex-northwind-commerce` |
| `ex-legacy-crm`, Legacy CRM | `~/Github/ex-legacy-crm` | `scryr-app/ex-legacy-crm` |

- For other named examples, check `~/Github/<name>` and `scryr-app/<name>`. Inspect each checkout's branch, status, remotes, and instructions before editing. Older remote URLs can still name `scryr-sh`. Verify the destination against the canonical repository before any remote write and preserve the checkout's Git configuration.
- Keep diffs and checks scoped to each repository. If the task includes updating an example in the running Scryr instance, use the example's current manifest and the documented Scryr execute or upload path. Check that the expected diagram and changed data are visible on the running instance.
