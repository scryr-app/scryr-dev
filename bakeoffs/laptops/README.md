# Which CI path should Scryr support?

Use the same Northwind release rehearsal on each laptop. Measure local feedback from both embedded VM engines and compare the operational tradeoffs with [native GitHub Actions](results/github/README.md). A laptop can collect the hosted reference. It cannot reproduce GitHub's scheduling, caches or artifact service locally.

## Choose a laptop

Each guide lives in its upload folder. The uploader selects the folder from the run ID and creates a new subdirectory for every series. Use this branch’s uploader even for measurements collected with the earlier kit.

| Setup and reports | Run ID prefix |
|---|---|
| [Ubuntu](results/ubuntu/) | `linux-` |
| [Windows 11 with WSL2](results/windows-11/) | `windows11-wsl2-` |
| [macOS on Apple Silicon](results/macos/) | `macos-` |

Use `git pull --ff-only` on `benchmark-laptop-reports` to collect the latest reports. [Hosted evidence](results/github/) stays separate.

## Download on each laptop

Use a dedicated clone. Run all commands from its root in Bash. On Windows 11 use an Ubuntu WSL2 shell and a directory under the Linux home directory. This measures the WSL2 guest, including its CPU and memory limits. On macOS use an Apple Silicon terminal without Rosetta. Intel macOS and native Windows have no matched pair in this kit.

```bash
git clone --single-branch --branch benchmark-laptop-reports https://github.com/scryr-app/scryr-dev.git scryr-ci
cd scryr-ci
mise trust
mise run contribute:benchmark:run -- --probe
```

Install Git and [mise](https://mise.jdx.dev/getting-started.html) 2026.9.5 or newer first. The probe records OS, kernel, architecture, CPU, RAM and a virtualization check. Linux must actually create a VM through /dev/kvm. If the probe fails, upload that blocked result with the steps below. Record whether the blocker is device access or missing nested virtualization. Do not substitute emulation or weaken sandbox settings.

## Prepare once per laptop

- Ubuntu and WSL2 need a compiler, Rust build dependencies, protoc, shasum and working unprivileged bubblewrap. For Ubuntu use `sudo apt install build-essential pkg-config libssl-dev libseccomp-dev protobuf-compiler clang cmake perl bubblewrap patch`. Check `bwrap --unshare-user --ro-bind / / -- /usr/bin/true`. Report an unavailable sandbox if local policy prevents it.
- On Apple Silicon install Xcode command line tools and protobuf. Check `protoc --version`. The SDK build ad hoc signs the SmolVM worker.
- All hosts need GitHub access to both repos, authenticated GitHub CLI, rustup, and Docker with a running Linux engine, native architecture and OCI image store. Check `gh auth status`, `docker info` and `rustup --version`. Allow substantial free disk for Rust, Chromium, image layers and two VM stores. Setup uses the existing Docker tags scryr-smolvm:228 and northwind-scryr:ci. Use a dedicated Docker context if those tags matter to other work.
- Use a trusted clone only. The trial runs repository code, downloads SDK assets and builds a patched SmolVM worker. It never publishes a diagram or deploys Northwind.

```bash
mise run contribute:benchmark:prepare -- --plans-only
time mise run contribute:benchmark:prepare
```

The fast step clones both pinned fixtures, runs their contract tests and compares their compiled plans. Full preparation builds the release CLI, one shared native-architecture worker image and SmolVM SDK host, and downloads a private Trivy database. The first command is optional. If setup fails, run the measurement command anyway to capture missing prerequisites. Add a short sanitized explanation to the generated README before uploading.

## Run and upload

Plug in, use normal power mode, stop heavy background jobs, prevent sleep and leave the laptop idle. Use local storage. Keep the same tool versions, image and scanner database through the series. Run one series at a time. Record power mode, WSL limits, setup time, manual fixes and any interruptions in the generated README.

```bash
mise run contribute:benchmark:run
```

The printed .cache/laptops/reports directory identifies this series. Use its final directory name below. A short smoke run uses `-- --repeats 1`. The default is five pairs per cache condition. Exit 0 means all passed, 1 means a release gate failed, and 2 means blocked or incomplete. A blocked probe exits 1. Preserve failures.

```bash
run=REPLACE_WITH_PRINTED_DIRECTORY_NAME
cat ".cache/laptops/reports/$run/README.md"
ls -lh ".cache/laptops/reports/$run"
bash bakeoffs/laptops/upload.sh "$run"
git pull --ff-only
```

Review the files before upload, including CPU details, case names and any notes. Only the four named outputs below are eligible. The uploader uses a fresh temporary clone of the latest benchmark branch, commits only that directory and pushes without force. It needs Git write access and uses the GitHub noreply identity if Git has no author. On a simultaneous push rejection retry the upload. Existing run IDs cannot be overwritten. Pull from a clean clone to collect everyone's results. Raw stdout, stderr, caches and binaries stay under .cache/laptops or crystal/target. Successful VM stores are removed. For a crash, inspect the printed private runtime paths and check for surviving guests before clearing trial state.

## Fixed inputs and controls

| Repository | Branch and pinned source | Role |
|---|---|---|
| scryr-dev | [boxlite](https://github.com/scryr-app/scryr-dev/tree/8ddbfcf7298d7cd6d9c0e9e61f2290f5c626b00d) | Both Rust backends, including Apple Silicon linkage |
| ex-northwind-commerce | [smolvm](https://github.com/scryr-app/ex-northwind-commerce/tree/c55d03b8cf79a998119ac0cc81dc88d6e673be1c/ci) | SmolVM 1.42.0 with the local seed patch |
| ex-northwind-commerce | [boxlite](https://github.com/scryr-app/ex-northwind-commerce/tree/5c969db99e925a19757061f07531e9aff52eda00/ci) | BoxLite 0.17.1 |
| ex-northwind-commerce | [native-actions](https://github.com/scryr-app/ex-northwind-commerce/tree/07054bba6280e752032ee153250ec091d9bd0559/.github/workflows/native-actions.yml) | 24 hosted jobs, independent native implementation |

The graph covers dependency validation, builds, PostgreSQL migration, packages, type checks, lint, browser and API tests, offline scans, preview, HTTPS smoke and final release policy. The native branch shares the application and manifest but implements jobs in ci/native.py. Check semantic parity before interpreting speed.

1. Two execution slots, two vCPUs and 2048 MiB per VM. Use one verified OCI archive per host, the same offline DB and a separate runtime store per backend. Image and DB digests can vary across laptops.
2. Preload each runtime once with an isolated result cache. This includes first-use work. Exclude it from steady-state comparisons. Each measured pair alternates which backend goes first. For each engine run cold with a new empty result cache, then warm with that same cache. Cold does not flush host page caches or rebuild images.
3. Verify 24 distinct planned jobs, exact cache hits (0 cold, 7 warm), 24 or 17 successful starts with matched deletes, empty BoxLite inventory, nonempty cases and consistent exit status. Stop an invalid engine and retain partial evidence. The wrapper timeout is 30 minutes per graph. Separate policy failures from infrastructure failures.
4. Native Actions is one shared remote control. To refresh, re-run **all jobs** of the linked native run on GitHub with billing approval, then run `python3 bakeoffs/laptops/actions.py RUN_ID ATTEMPT` using Python 3.11+ and authenticated gh. Commit the new JSON on this branch separately. Classify by observed cache decisions. A rerun may be warm. Unknown or partial caches stay separate. Never count one hosted attempt three times.

## Data and decision rules

Each run directory inside a laptop folder uses platform, UTC time and a random suffix. Schema 1 includes the following files.

- `host.json` records host capabilities, Scryr revision, fixture revisions, versions, binary, database and image SHA-256 values when prepared, repeat count and issues.
- `plan.json` holds the common compiled graph when available.
- `raw.jsonl` has one record per invocation, including preload and invalid attempts. It stores pair, backend, mode, UTC start, monotonic wall milliseconds, child user/system CPU seconds, exit, status, suite/name/status triples and raw scheduler events. Job events include staging, guest and end times in ms, artifact bytes, cache reason and key. The scheduler field named `key` is stored as `cache_sha256` in both local and hosted JSONL. CPU accounting covers waited-for children and may omit detached processes. Scheduler time is the last job end offset. Wrapper wall time includes input staging, scanning, CLI and teardown. Concurrent job durations overlap.
- `README.md` reports each outcome and matched passing wall-time medians. A SmolVM/BoxLite ratio above 1 favors BoxLite. Keep gate-failed runs for separate analysis even when both fail identically.

Group by host, plan, binaries, image, DB and cache mode. Match by series and pair. Require identical case outcomes, no invalid cleanup and at least five passing pairs per host and mode before recommending a default. Report count, median, range, paired ratios, setup effort and failure rate including blocked hosts. Repeat noisy or close results with reversed starting order in a follow-up experiment. Use 20 or more pairs before quoting p95. Compare job stages, bytes and lifecycle events to explain differences. Never average across different CPUs to infer an OS effect.

For the CI decision, first require correct evidence, isolation, reliable teardown and support on required hosts. Then weigh time to feedback, portability, patch and signing burden, cache reuse, runner minutes, artifact transfer and maintenance. Measure full hosted VM workflow time including provisioning before comparing total CI cost with Actions. Verify cancellation, cache corruption and source edits separately using the [original protocol](../../MICROVM-BAKEOFF.md) and [Northwind checks](https://github.com/scryr-app/ex-northwind-commerce/blob/5c969db99e925a19757061f07531e9aff52eda00/ci/README.md). Leave the decision open if evidence differs or success is missing. A local VM plus hosted release gate is also a candidate.
