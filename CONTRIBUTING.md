# Contributing

Scryr's mise tasks follow four workflows: `contribute:*`, `verify:*`,
`release:*`, and `deploy:*`. Component selectors match repository directories:
`manifest` is the Python SDK and samples, `crystal` is the Rust CLI/server, and
`map` is the Vite frontend. `docs` is the Astro documentation site.

All task implementations live in [mise.toml](mise.toml). There are no aliases or
external task scripts. Run commands from the repository root. `mise tasks ls`
lists public commands; `internal:*` helpers are hidden from that list.

## Contribute

### Local setup

Install [mise](https://mise.jdx.dev/getting-started.html) 2026.9.5 or newer, then:

```bash
mise install
mise run contribute:setup
mise run contribute:oss
```

Open `http://127.0.0.1:3000`; the API runs at
`http://127.0.0.1:8000/graphql`. Rust restarts on source or SDK changes, and Vite
provides hot reload. Ctrl+C stops both processes. After making changes, run:

```bash
mise run pre-commit
```

`pre-commit` runs `contribute:fix` followed by `verify`. It applies formatting and
lint fixes to source files, then runs the full CI checks. Review the resulting
diff before committing. This is a command to run, not an automatically installed
Git hook. Run `mise run contribute` to show this workflow in the terminal.

The checked-in lockfiles select tool and dependency versions. Use
`mise install --locked` to require the recorded tool artifacts. After intentionally
changing tool pins, run `mise lock` and review the generated `mise.lock` diff.
The shared `task_config.dir` keeps tasks rooted in the checkout. Mise provides
Python for repository automation, uv for locked Python workspace commands, Rust
for the CLI and server, Node.js and npm for Map and docs, and watchexec for server
reloads. Map installs Vite+ from its npm lockfile. Deployment and publishing
tools are installed on demand by their tasks. Put personal cloud configuration
in ignored `mise.local.toml`. Copy
[mise.local.toml.example](mise.local.toml.example) as a starting point.

### Development modes

| Command                                             | Behavior                                                     | Prerequisites                             |
| --------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------- |
| `contribute:oss`                                    | Rust reload and Vite HMR with SQLite and local auth          | Contributor setup                         |
| `contribute:cloud`                                  | Rust reload and Vite HMR with Turso and Clerk or demo access | Development cloud credentials             |
| `contribute:cloud:remote-map`                       | Local Vite HMR against the deployed Fly API                  | Cloud credentials and `CLOUD_GRAPHQL_URL` |
| `contribute:oss:server` / `contribute:cloud:server` | Watch and restart only the server                            | Corresponding mode's setup                |
| `contribute:oss:map` / `contribute:cloud:map`       | Run only Vite HMR                                            | Corresponding mode's setup                |
| `contribute:docs`                                   | Run the Astro documentation development server               | Contributor setup                         |

OSS mode removes cloud database/auth variables and selects local auth even when
`mise.local.toml` contains cloud configuration. SQLite and runtime state live in
`.cache/oss`. Local auth grants a shared writable identity; the contributor server
binds to loopback.

Cloud mode defaults to Clerk and requires `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `CLERK_SECRET_KEY`,
and `VITE_CLERK_PUBLISHABLE_KEY`. Use a development database and Clerk instance.
Both application processes run locally; the database is remote. Configure Clerk
to allow `http://127.0.0.1:3000`.

For `contribute:cloud:remote-map`, set `CLOUD_GRAPHQL_URL` to an HTTPS Fly
`/graphql` endpoint and allow the local Vite origin in Fly's CORS configuration.
This mode does not start a local Rust server.

### Local runtime controls

Run `mise run contribute:oss:runtime` from the checkout root to enable actions
for services declared in the local `index.scry`. Open Map and select **Runtime**
in the Scryr diagram to view startup commands and ports and to **Start**, **Stop**,
**Restart**, or **Probe** a service. The card shows the last probe beneath each
service name and recent output from managed services in **Logs**. Start Map from
the terminal with `mise run contribute:oss:map` if it is down. Probe works for a
service started in another terminal. Stop and Restart require a service started
by the runner.

Each `LocalService` declares the foreground command, loopback readiness URL,
and optional internal service port in Python. The runner loads the local
checkout's declarations at startup. Restart the runner to pick up changes to
those declarations. When you stop the runner, its managed services stop.

Once the API is ready, upload the checkout's `index.scry` from a temporary
directory to see the Runtime card on the Scryr CLI block. This keeps nested
development projects and tool caches out of the uploaded source snapshot.

```bash
scryr_manifest_dir=$(mktemp -d)
cp index.scry "$scryr_manifest_dir/index.scry"
crystal/target/debug/scryr push --manifest-dir "$scryr_manifest_dir" \
  --endpoint http://127.0.0.1:8000/graphql
rm -r "$scryr_manifest_dir"
```

For an isolated OSS worktree, set `SCRYR_LOCAL_API_PORT`, `SCRYR_LOCAL_MAP_PORT`,
and `SCRYR_LOCAL_STATE_DIR` before starting the runner and Map. Use the same port
variables when uploading the diagram so its declared ports match the services.
Set `SCRYR_LOCAL_RUNTIME_MANIFESTS` to a colon-separated list of additional
trusted local `index.scry` paths to enable actions for diagrams from other
checkouts. Those commands run from their own manifest directory.

If another checkout already owns port 4300, set `SCRYR_LOCAL_RUNTIME_PORT`
when starting the additional runner and set `VITE_SCRYR_LOCAL_RUNTIME_PORT`
to the same port in that Map checkout's local Vite environment. Keep the
runner's `SCRYR_LOCAL_API_PORT` and `SCRYR_LOCAL_MAP_PORT` aligned with its stack.

### Generation and builds

```bash
mise run contribute:generate:graphql        # Generate frontend GraphQL types
mise run contribute:generate:manifest-types # Generate manifest field metadata
mise run contribute:seed:samples            # Upload sample manifests locally
mise run contribute:generate:samples        # Refresh bundled cloud starter diagrams
mise run contribute:build                   # Build all development artifacts
```

GraphQL generation and sample upload reuse the local server or start one
temporarily. `contribute:build:manifest`, `contribute:build:crystal`, and
`contribute:build:map` build individual components after contributor setup.
Development builds do not prepare the standalone CLI's embedded UI; use
`release:build` for that.

Cloud servers bundle generated sample diagrams and their editable source snapshots
in `crystal/crystal-server/src/samples.generated.json`. After changing the sample
sources or their SDK output, run `contribute:generate:samples` and include the
generated catalog in the change. `verify:crystal` checks that it is current.

### VS Code debugging

Open the repository folder or either checked-in `.code-workspace` file. Install
the recommended Rust Analyzer, CodeLLDB, Python, and Oxc extensions. Ensure
`mise` is on the PATH inherited by VS Code.

- **Debug OSS** and **Debug CLOUD** launch Rust under CodeLLDB and a browser
  against Vite. The checked-in editor tasks call `contribute:oss:debug` or
  `contribute:cloud:debug`, which build Rust with symbols and write a private
  `.cache/debug-<mode>.env`. The corresponding `contribute:<mode>:map` task
  starts Vite and waits for it to be ready.
- Rust breakpoints work in both local server modes, including calls to Turso.
  Restart the debug session after Rust edits. Vite continues to hot reload.
- **Rust: attach to running server** attaches to a watcher-started process. A
  restart changes the PID, so attach again afterward.
- **Browser: hosted Vercel** opens a deployment URL. Source breakpoints in a
  hosted build require source maps from that build.

Stop a running contribution stack before launching a debug compound to free
ports 8000 and 3000. Debugging uses open-source CodeLLDB and VS Code's built-in
JavaScript debugger.

## Verify before a pull request

```bash
mise run verify       # All CI checks, including standalone release smoke tests
mise run pre-commit   # Apply fixes, then run the same complete verification
```

`verify` sequentially runs `verify:automation`, `verify:manifest`,
`verify:crystal`, `verify:map`, and `verify:release`. GitHub Actions calls those
same tasks in separate jobs. Component suites prepare their dependencies;
verification does not apply source fixes or publish anything. Builds can refresh
generated assets. The automation suite validates mise task definitions, checks
workflow policy, runs automation regressions, validates workflow syntax, and scans
Git history for secrets.

Manifest uses
`uv check --all-packages --locked` for workspace types, with a separate explicit
check for `.scry` files because uv's discovery currently only includes Python
extensions. Both use the ty version in `manifest/uv.lock`; Ruff and pytest also
run through locked uv environments. Rust verification uses Cargo's warning-denial
policy and checks every target with `--keep-going`; compile checks also report
future incompatibilities.

For faster feedback after `contribute:setup`:

| Command                                             | Scope                                                |
| --------------------------------------------------- | ---------------------------------------------------- |
| `verify:static`                                     | Formatting checks, lint, and types across components |
| `verify:test`                                       | Unit tests, then integration tests                   |
| `verify:manifest` / `verify:crystal` / `verify:map` | One component's complete CI suite                    |
| `verify:lint:crystal`                               | Rust Clippy                                          |
| `verify:format:manifest`                            | Python formatting checks                             |
| `verify:types:map`                                  | TypeScript type checks                               |
| `verify:test:unit:crystal`                          | Rust unit tests                                      |
| `verify:test:integration:manifest`                  | Python sample integration tests                      |
| `verify:workflows`                                  | Mise-only workflow and local composite-action policy |
| `verify:release`                                    | Build and smoke-test the standalone CLI              |

Use `contribute:fix` to apply formatting and lint fixes without verification.
CLI tests need network access when provisioning managed Python for the first time.
Automation checks provision pinned PyYAML through uv without installing the SDK.

Open focused pull requests against `main`. Do not commit generated build churn
unless intentionally updating bundled assets. Release builds and crystal checks
refresh the embedded manifest SDK automatically. Include version, platform,
reproduction steps, and relevant logs in bug reports.

### GitHub Actions contract

Every workflow `run` step must be exactly `mise run <declared-task>`. Both `.yml`
and `.yaml` files are checked structurally, including quoted commands, YAML
blocks, local reusable workflows, and local composite actions. Unknown tasks,
additional shell commands, dynamic task names, and custom shell command wrappers
are rejected. Local actions must be composites whose commands follow this rule.

Workflow YAML owns triggers, permissions, environments, matrices, and artifact
transfer. The approved external actions are checkout, mise installation, artifact
upload, and artifact download; changes to that list require updating the policy
in mise. Dependency-graph submission calls
`internal:github:submit-dependencies`; it writes to GitHub and is not part of
local verification.

## Release the standalone CLI

Run `mise run release` for the command guide. The normal maintainer path is:

```bash
mise run release:start vX.Y.Z
mise run release:brew vX.Y.Z
```

`release:start` requires a clean `main` checkout that exactly matches
`origin/main`. It verifies every release-managed package version, creates an
annotated tag, and pushes it. `release:brew` may be started immediately: it waits
for the tag-triggered Release workflow, requires exactly one draft containing
four archives, four checksums, four Homebrew copies, and `SHA256SUMS`, publishes that draft
by its numeric GitHub release ID, and waits for Homebrew distribution to finish.
It is safe to rerun after a correctly populated release has been published.

Do not create a GitHub Release or draft manually. The Release workflow owns draft
creation; pre-creating one can produce duplicate releases for the same tag. Use
`mise run release:status vX.Y.Z` for a read-only view of the matching workflows
and release records.

### Build and install locally

```bash
mise run release:build
mise run verify:release:smoke
mise run contribute:oss:install
```

The output is `crystal/target/release/scryr`. It embeds the Vite UI, Python SDK,
and generated sample architectures. Its HTTP server uses a relative `/graphql`
URL and local auth. No checkout, Node installation, or cloud account is required
at runtime. First manifest execution downloads Scryr-managed uv/Python and Python
dependencies; it is not an entirely offline Python runtime.

`verify:release:smoke` requires an existing release build and exercises the SDK
outside the checkout, the HTTP UI, readiness, and a GraphQL upload.
`verify:release` performs both the build and smoke test.
`contribute:oss:install` builds the CLI, copies it to
`${SCRYR_CLI_INSTALL_DIR:-$HOME/.local/bin}`, and configures supported shell
profiles. `release:build:docker` builds a local server image and needs Docker.

### Create the GitHub release

1. Update versions consistently in the crystal crate `Cargo.toml` files,
   manifest project `pyproject.toml` files, and map's `package.json` and
   `package-lock.json`. Refresh affected dependency lockfiles and merge the
   version change into `main` with verification passing.
2. Run `mise run release:start vX.Y.Z`. After
   `release:validate`, the tag-triggered Release workflow runs the shared CI
   checks alongside `verify:release` plus `release:package` on Linux and macOS,
   each for x86_64 and ARM64. The release-specific CI call skips its redundant
   standalone build because every platform package is already smoke-tested.
3. Run `mise run release:brew vX.Y.Z`. GitHub Actions collects the four archives
   and checksums in `dist/release` and calls `release:draft`; the task verifies
   and publishes that generated draft, then waits for distribution.

For local stage execution, check out the exact tag and set `RELEASE_TAG=vX.Y.Z`.
`release:validate` requires the tag, `HEAD`, `origin/main`, and package versions
to agree, with the tagged commit on `main`. Fetch tags and main history first.
`release:package` archives the current machine's tested binary; it does not
cross-compile. `release:draft` requires all four platform archives, matching
checksums, and GitHub authentication (`GH_TOKEN` and `GH_REPO`).

### Distribute the published release

Publishing a stable GitHub Release triggers the Distribute OSS workflow. For a
manual run, choose its published tag. It calls `release:validate` followed by
`release:distribute` from that tag's checkout, using the `publish` environment.

To execute those same stages locally from the tag's checkout:

```bash
export RELEASE_TAG=vX.Y.Z # Replace with the actual published stable tag
mise run release:validate
mise run release:distribute
```

Set `GH_REPO`, GitHub authentication, `HOMEBREW_TAP`, and
`HOMEBREW_TAP_TOKEN` as shown in `mise.local.toml.example`. Distribution validates
settings, downloads and verifies the published artifacts, prepares the formula,
and publishes it to the Homebrew tap. A draft or prerelease is not eligible.

The formula uses byte-identical `homebrew-scryr-*.tar.gz` copies. Release
verification downloads only the ordinary archives so it does not increment the
Homebrew counters. Anyone can fetch the public copies directly, and upgrades
and retries can also count. These totals measure downloads, not installations
or unique users. Earlier shared archives are excluded.

The Homebrew download counts workflow runs daily at 06:23 UTC or manually.
It uses the repository variable `PUBLIC_POSTHOG_PROJECT_TOKEN` for PostHog US
and read-only GitHub access. Each `homebrew_download_snapshot` records a
cumulative GitHub asset counter, asset ID, release tag and platform with one
fixed reporting ID and person profiles disabled. Take the maximum per asset ID
before summing across assets. Rerunning the job will not inflate totals.
No CLI instrumentation is involved.

`release:distribution:prepare` prepares the formula without publishing.
`release:distribute:homebrew` is the targeted maintenance operation for updating
the tap and requires its credentials and prepared input.

## Deploy cloud

Run `mise run deploy` for the command guide. Create the Turso database, Fly app,
Clerk instance, and Vercel project first. Configure Vercel with `map` as its
project root and a Node version compatible with `map/package.json`. Deployment
updates configured resources; resource creation and billing are account setup.

Supply the values in `mise.local.toml.example`. Beyond cloud development
credentials, deployment requires `FLY_API_TOKEN`, `FLY_APP`, `CLOUD_GRAPHQL_URL`,
`CORS_ALLOWED_ORIGINS`, `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID`.
CORS must include the exact Vercel frontend origin.

Set `SCRYR_CLOUD_AUTH_MODE` explicitly to `demo` or `clerk` for deployment.
Set the same variable in GitHub’s `production` environment. Use a release tag
that includes the `deploy:check-auth` task. Older tags fail before deployment. The Fly configuration deliberately rejects
startup without the mode override supplied by `deploy:fly`. Keep Vercel’s
production `VITE_SCRYR_AUTH_MODE` in sync for automatic builds.

In GitHub Actions, run **Deploy cloud** with the versioned release tag. The
workflow checks out and validates that tag, then deploys using the `production`
environment. To run the same stages locally, check out the tag, fetch main
history, configure credentials, and execute:

```bash
export RELEASE_TAG=vX.Y.Z # Replace with the actual release tag
mise run release:validate
mise run deploy:cloud
```

The task checks configuration, builds the CLI and cloud UI, runs `scryr migrate`
against Turso, stages Fly secrets, deploys from the repository-root Docker
context, and builds/publishes Vercel production output. Fly uses
`crystal/Dockerfile` and the Docker Rust version from mise. Its embedded UI
uses a relative API endpoint. Vercel serves the primary frontend and targets
the public Fly API.

`deploy:database:migrate`, `deploy:fly`, `deploy:vercel`, and `deploy:secrets`
allow targeted maintenance. Run `deploy:build` before standalone `deploy:fly`.
Migration reuses the server's schema upgrade logic; it does not create databases
or seed sample data. Failure stops subsequent steps. Provider deployments are
sequential, not atomic.

With Clerk authentication, an organization's first diagram read installs its own
editable starter diagrams in the `samples` folder. This also covers existing
organizations on their next visit. A durable marker and all inserts commit in one
transaction, so retries do not duplicate samples or overwrite edits. Deleted
samples stay deleted, and later releases do not refresh an already seeded
organization. Existing identifier or source-location collisions preserve that
organization's source and skip the conflicting sample source. Local-auth workspaces
continue to use explicit uploads through `contribute:seed:samples`.

### Temporary read-only demo

While Clerk is active, populate a dedicated organization with the Northwind
diagrams and reports. Review everything in that organization for public access,
including raw reports. Demo mode grants anonymous visitors read access to the
organization after a Cloudflare Turnstile check. Sessions last 30 minutes.

Set these values in `mise.local.toml` for `contribute:cloud` or `deploy:cloud`,
or in the GitHub `production` environment for the deployment workflow.

- Set `SCRYR_CLOUD_AUTH_MODE=demo` and `DEMO_ORG_ID` to the dedicated Clerk organization ID.
- Register a Turnstile widget for the Map frontend. Set `VITE_TURNSTILE_SITE_KEY`
  to its public key and `TURNSTILE_HOSTNAME` to the exact frontend hostname
  without scheme or port. Only that hostname can start a session.
- Store `TURNSTILE_SECRET_KEY` and `DEMO_SESSION_SECRET` as secrets. Generate
  the latter independently with `openssl rand -hex 32`.

The cloud tasks set both server `AUTH_MODE` and frontend `VITE_SCRYR_AUTH_MODE`.
Restart both development processes or redeploy both services together. To
restore sign-in, set `SCRYR_CLOUD_AUTH_MODE=clerk` with the Clerk credentials
and repeat the restart or deployment.
