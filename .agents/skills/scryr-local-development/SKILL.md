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

## Populate a new worktree's OSS stack with Northwind

After a new worktree's OSS API is ready, use its compiled Scryr CLI to upload Northwind Commerce and collect its reports before handing over the URL.

1. Set the CLI path to the absolute path of the just-built worktree binary (`crystal/target/debug/scryr` for `contribute:oss`). Set the endpoint to that worktree's loopback `/graphql` URL and reserve a directory under the worktree's `.cache` for the CLI's managed state.
2. From the `ex-northwind-commerce` checkout root, capture its `git rev-parse HEAD` and run `"$scryr_cli" push --endpoint "$endpoint" --git-commit-sha "$revision" --scryr-dir "$scryr_state"`. This executes the checkout's `index.scry`.
3. Follow Northwind's README to generate the report inputs for that revision. Run `mise run health:demo` for the API, cache, and payments JUnit reports, and generate the web unit and Playwright reports. Run `mise run security:scan` to generate fresh Trivy reports. If Trivy is missing, use `mise run --tool github:aquasecurity/trivy@VERSION security:scan` with the version pinned in Northwind's CI. The Health demo includes intentional test failures, errors, and skips.
4. Use `index.scry` to find the collector names. Run `"$scryr_cli" collect "$collector" --endpoint "$endpoint" --git-commit-sha "$revision" --scryr-dir "$scryr_state"` for each collector. Run the local report collectors even if a GitHub delivery collector is blocked by credentials or connectivity.
5. Verify the diagram and local report revisions through the local API. Check that GitHub delivery observations were recorded. Include any collectors that could not upload in the handoff.

## Resolve example repositories

| Reference | Local checkout | GitHub repository |
| --- | --- | --- |
| `ex-northwind-commerce`, Northwind | `~/Github/ex-northwind-commerce` | `scryr-app/ex-northwind-commerce` |
| `ex-legacy-crm`, Legacy CRM | `~/Github/ex-legacy-crm` | `scryr-app/ex-legacy-crm` |

- For other named examples, check `~/Github/<name>` and `scryr-app/<name>`. Inspect each checkout's branch, status, remotes, and instructions before editing. Older remote URLs can still name `scryr-sh`. Verify the destination against the canonical repository before any remote write and preserve the checkout's Git configuration.
- Keep diffs and checks scoped to each repository. If the task includes updating an example in the running Scryr instance, use the example's current manifest and the documented Scryr execute or upload path. Check that the expected diagram and changed data are visible on the running instance.
