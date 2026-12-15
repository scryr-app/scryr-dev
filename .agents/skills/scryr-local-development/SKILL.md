---
name: scryr-local-development
description: Start, implement, and verify Scryr in local OSS. Use for stack startup and restart, local implementation and validation, worktree previews, and sibling examples such as Northwind Commerce and Legacy CRM. Sets up all five Northwind environments for sample runs.
---

# Scryr local development

## Use the main worktree

- Inspect `git worktree list --porcelain` and `git status --short --branch`. Work in the primary Scryr checkout, normally `~/Github/scryr-dev`, even if it is on a feature branch. Create or select a separate worktree only when the user asks for one. Keep the user's changes intact. If switching branches would disturb their work or the running stack, keep working where safe and report the blocker for the branch change.
- Read `CONTRIBUTING.md` and the applicable component's `AGENTS.md`. Run mise from the checkout root. Use the task's issue branch naming and tracking workflow when applicable.

## Test using the running OSS stack

- Use the user's `mise run contribute:oss` stack in their other terminal. Check the UI at `http://127.0.0.1:3000` and server readiness at `http://127.0.0.1:8000/ready`. The API is at `http://127.0.0.1:8000/graphql`. Confirm the stack serves the intended checkout and picked up the change before reporting a live test result. Exercise the changed behavior in the browser, through the API, or with the CLI as appropriate.
- Set up the [Northwind environments and child diagrams](#populate-or-refresh-northwind-in-oss) on every requested OSS startup or restart.
- Leave the user's processes running. If the stack is unreachable, serves a different checkout, or fails to reload, diagnose and run the independent checks. Report the live validation gap. Start or restart a stack only when requested. For an explicitly requested separate worktree, use isolated runtime state and check port availability before starting any stack.
- Run relevant component checks and the verification required by `AGENTS.md`. Report those results alongside any live behavior verified.

## Populate or refresh Northwind in OSS

Every local OSS startup, restart, or Northwind refresh requires environment setup. Once the API is ready, publish and collect **Local, Dev, Staging, QA, and Prod** with an explicit `SCRYR_DEPLOYMENT` for each. Apply this workflow to reused stacks and isolated previews too. A request for Northwind as the only diagram limits the sample catalog to the Northwind diagram family and its children. It still requires all five environment variants unless the user explicitly specifies a smaller set of environments.

Use the requested environment set throughout the steps below. Before reporting the setup complete, verify every requested scoped diagram at the current Northwind revision, its environment-specific API test suite, and working Runtime controls. Use the installed `scryr-northwind-evidence` skill when available to verify the parent diagram's tests, vulnerability reports, and live metrics together.

1. Set the CLI path to the absolute path of the just-built worktree binary (`crystal/target/debug/scryr` for `contribute:oss`). Set the endpoint to that worktree's loopback `/graphql` URL and reserve a directory under the worktree's `.cache` for the CLI's managed state.
2. From the Northwind checkout capture its `git rev-parse HEAD`. Stage the manifest, its local imports, and its explicitly referenced public source files from that revision in a temporary upload directory. Keep local secrets, environment files with credentials, and private scan outputs outside the upload. For each environment (`local dev staging qa prod`), run `SCRYR_DEPLOYMENT="$environment" "$scryr_cli" push --manifest-dir "$upload_dir" --endpoint "$endpoint" --git-commit-sha "$revision" --scryr-dir "$scryr_state"`. The manifest declares the full parent diagram and its checkout and catalog children. Run collectors and the Runtime runner from the checkout or a working copy of that revision.
3. Follow Northwind's README to regenerate report inputs from the revision you uploaded. Run `mise run health:demo` for the API, cache, and payments JUnit reports. Use **Compare environments in Scryr** in the README to generate the distinct Staging, QA, and Prod API JUnit reports. Generate the storefront unit and Playwright reports. Local and Dev share the demo input with separate histories. The demo includes intentional failures, errors, and skips. Run `mise run security:scan` for all four Trivy reports, `mise run security:grype` for the storefront SARIF report, and `mise run settings:collect` for the settings reports. If Trivy is unavailable, use `mise run --tool github:aquasecurity/trivy@VERSION security:scan` with the version pinned in Northwind's CI.
4. Bring up the real local telemetry dependencies using Northwind's README. Register Northwind with `SCRYR_LOCAL_RUNTIME_MANIFESTS`. Check the active Map's `VITE_SCRYR_LOCAL_RUNTIME_PORT` before starting the runner and match it with `SCRYR_LOCAL_RUNTIME_PORT`. The default is 4300. Match the runner's Scryr API and Map ports to the displayed stack. Use the default workstation runner or `SCRYR_DEPLOYMENT=local`. Start both services and verify the service IDs from the Local diagram’s Runtime cards. Use the Map origin to verify status and a **Probe** action for each service.
5. For each environment, run `SCRYR_DEPLOYMENT="$environment" "$scryr_cli" collect --endpoint "$endpoint" --git-commit-sha "$revision" --scryr-dir "$scryr_state"` for all declared collectors, including tests, vulnerabilities, settings, delivery, and metrics. Continue the other collectors if a dependency or collection fails. Generate read-only catalog requests across at least two API export intervals to populate rate and latency series. Keep `scryr collect --watch` running for each environment against the same endpoint and revision for live updates.
6. Query `scryrMaps` and confirm `northwind_commerce_diagram@local`, `@dev`, `@staging`, `@qa`, and `@prod` at the uploaded revision. For a Northwind-only preview, confirm that every top-level picker option belongs to Northwind. Verify each variant's configured API JUnit suite and current test and vulnerability counts, settings and delivery observations, and non-null metrics samples through the running API. Pass the full scoped identifier as `--diagram` to the evidence script. If any variant, collector, or service is blocked, report what is missing.
7. Open `/?diagram=northwind_commerce_diagram@local` on the active Map, or use the requested scoped environment if Local was excluded. Verify that **Compare environments** offers the other published environments. Open **Northwind Checkout Internals** from the **nwapi** block's Child Diagrams card. Confirm that **Checkout Endpoint** connects to **Checkout Risk Scoring** and **Stripe Payment Client**, then use the return control to restore the parent. Open **Northwind Catalog Internals** from the same block and verify that **Catalog Endpoint** reads **Product Catalog**. Include the scoped parent URL in the handoff.

## Resolve example repositories

| Reference | Local checkout | GitHub repository |
| --- | --- | --- |
| `ex-northwind-commerce`, Northwind | `~/Github/ex-northwind-commerce` | `scryr-app/ex-northwind-commerce` |
| `ex-legacy-crm`, Legacy CRM | `~/Github/ex-legacy-crm` | `scryr-app/ex-legacy-crm` |

- For other named examples, check `~/Github/<name>` and `scryr-app/<name>`. Inspect each checkout's branch, status, remotes, and instructions before editing. Older remote URLs can still name `scryr-sh`. Verify the destination against the canonical repository before any remote write and preserve the checkout's Git configuration.
- Keep diffs and checks scoped to each repository. If the task includes updating an example in the running Scryr instance, use the example's current manifest and the documented Scryr execute or upload path. Check that the expected diagram and changed data are visible on the running instance.
