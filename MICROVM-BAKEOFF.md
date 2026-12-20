# Scryr bake-off • Typed collector DAGs in Linux guests

**Decision to make** — Which runtime can execute the same Scryr collector on an Apple Silicon Mac and a cloud Linux host with the least overhead and operational complexity? Start with SmolVM and BoxLite. A winner needs measured results on both hosts.

This is a design and handoff for separate implementation threads. The SDK and CLI additions below are proposals. No runtime has been benchmarked. Use the same shared implementation and fixture in every trial.

**Fastest way to rule out a runtime** — Before investing in the scheduler, run the first step of each trial with a fixed Linux image and a trivial Python worker. Have it read an input, write a result, exit with a known nonzero code and then repeat under cancellation. Check file transfer, network controls and cleanup. This can expose a host incompatibility early. Only the full DAG run counts for scoring.

## 1. The author writes one index.scry

Keep the environment, tool versions, job bodies, resource limits, cache policy, graph edges and collector binding here. Source files, tests and application lockfiles are inputs. Scryr generates any mise configuration, launch specification and image metadata. No hand-maintained CI workflow, VM YAML, Dockerfile, second Python pipeline or per-backend job definitions.

The example builds one service, tests it and returns JUnit evidence. The extra test-file parameter lets us edit tests without invalidating the build. With a suite bundled into the build, the same API permits `def start_integration_tests(my_web_service_build: NodeBuildSrc) -> JUnitReport`.

```python
from scryr import Diagram, Forge, JUnitCollector, Manifest
from scryr.jobs import (
    Cache,
    DirectoryArtifact,
    FilePath,
    JUnitReport,
    MicroVM,
    Network,
    dag,
    job,
    output,
    run,
    source,
)

tools = Forge(
    identifier="web-ci",
    tools={"python": "3.14.6", "node": "26.15.0", "npm:esbuild": "0.25.12"},
)
linux = MicroVM(
    forge=tools,
    base="debian:bookworm-slim",
    cpus=2,
    memory_mib=2048,
    timeout_seconds=120,
    network=Network.LOOPBACK,
)


class NodeBuildSrc(DirectoryArtifact):
    """A runnable Node service with server.mjs at its root."""


@job(vm=linux)
def build_my_web_service(path: FilePath) -> NodeBuildSrc:
    dist = output.directory("dist")
    run([
        "esbuild", str(path), "--bundle", "--platform=node", "--format=esm",
        f"--outfile={dist / 'server.mjs'}",
    ])
    return NodeBuildSrc(path=dist)


@job(vm=linux, cache=Cache.NEVER)
def start_integration_tests(my_web_service_build: NodeBuildSrc, suite: FilePath) -> JUnitReport:
    xml = output.file("integration.xml")
    result = run(
        ["node", "--test", "--test-reporter=junit", f"--test-reporter-destination={xml}", str(suite)],
        env={"SERVICE_MODULE": str(my_web_service_build.path / "server.mjs")},
        check=False,
    )
    return JUnitReport(path=xml, exit_code=result.exit_code)


@dag
def web_ci() -> JUnitReport:
    build = build_my_web_service(path=source("web/server.ts"))
    return start_integration_tests(
        my_web_service_build=build,
        suite=source("tests/integration.test.mjs"),
    )


web = Manifest(
    identifier="web",
    title="Web service",
    forges=[tools],
    collectors=[JUnitCollector(identifier="web-integration", job=web_ci)],
)
diagram = Diagram(title="Storefront", manifests=[web])
```

**Authoring rules**

- `@job` preserves the callable signature for IDEs and ty. Parameters and the return annotation define named input ports and a typed output. Use frozen Pydantic v2 models for composite results, for example a bundle with `server` and `assets` fields. Each artifact field gets its own digest. A consumer of only `bundle.server` depends on that field. Support typed scalar parameters and defaults. Reject missing annotations, `Any`, opaque objects and variadic inputs.
- `@dag` marks an ordinary typed function for graph compilation. Compile its source with Python's AST from the supplied manifest text. Support local assignments, typed job calls, keyword arguments, literals, declared source paths, named output selections and a return expression. Bind arguments against signatures. Assign a stable invocation ID per call site. Reusing a variable reuses one producer. Reject recursion, cycles, invalid paths, duplicate IDs, unsupported control flow and incompatible ports with file, line and parameter diagnostics before VM allocation. Do not execute the DAG body to discover edges or pretend a future is a concrete artifact.
- `source()` describes manifest-relative input. At execution Scryr snapshots it once and passes a guest-local `FilePath`. The SDK type deliberately avoids validating a host path in the browser. Resolve outputs under a fresh job directory. Verify required file kinds and declared schemas at each boundary. No Python pickles or host absolute paths in the wire format.
- `@job` defaults to automatic content caching for deterministic, closed inputs. Integration tests explicitly request fresh observations. Runtime selection belongs to the operator, just like selecting a machine. Passing a different backend to the CLI must leave the graph unchanged.

### Prove it is a DAG

Start with the two-node example. Then replace its graph with the following in the shared fixture. Use the exact same expanded fixture across all trials. Implement `merge_junit` as a third decorated function in that same file with `Cache.NEVER`. It takes two `JUnitReport` values, writes a single valid testsuites document with unique suite names and propagates either failure. Include both passing and failing assertions.

```python
@dag
def web_ci() -> JUnitReport:
    build = build_my_web_service(path=source("web/server.ts"))
    api = start_integration_tests(build, source("tests/api.test.mjs"))
    health = start_integration_tests(build, source("tests/health.test.mjs"))
    return merge_junit(api=api, health=health)
```

```text
web/server.ts ──► build ──┬──► API tests    ◄── tests/api.test.mjs
                          │         └────────┐
                          │                  ├──► merge ──► web-integration
                          └──► health tests ─┘
                                    ▲
                          tests/health.test.mjs
```

The service exports a factory for a Node HTTP server with /health and /api/version. Each test imports SERVICE_MODULE, listens on an ephemeral guest loopback port, makes a real request and closes the server. No host service, public port, package download or external database is required. A cold run boots four guests. A warm run boots three. The two test invocations must overlap when two slots are available. The collector records evidence outside the guests.

## 2. Shared implementation thread • complete once

1. **Freeze the fixture and API.** Add a trusted sample under `manifest/tests/samples/`. Implement public exports in `manifest/scryr/src/scryr/` and use Python 3.14, matching the SDK and CLI interpreter. Type-check the positive examples and a negative fixture that passes a JUnit report to a build input. Add tests for forward references, field selection, fan-out, fan-in, cycles, missing outputs and existing file-based collectors.
2. **Compile and inspect.** Define a versioned plan with node IDs, function identities, schemas, input bindings, source descriptors, Forge references, VM limits and collector roots. Make `scryr collect web-integration --plan` a proposed read-only view. Ordinary discovery, push, editor rendering and planning must never invoke a job, install tools or start a VM. Existing manifests execute Python at import time. Keep the first trial to trusted manifests and separate job execution from import. Treat safe loading of untrusted manifests as a separate prerequisite before running third-party PRs.
3. **Resolve the environment once.** Reuse `Forge.to_mise_dict()` and Crystal's `render_mise_toml` path in `crystal/crystal-cli/src/commands/generate/outputs.rs`. Render into isolated staging. Resolve and record the base digest, architecture, mise binary, pinned tools, OS prerequisites, SDK and worker. Build a Linux toolchain image with mise install on a matching Linux builder, then export the exact OCI digest and flattened root filesystem for that architecture. Include the Python worker, its locked dependencies and an explicit tool PATH. Prove all tools work offline. Keep the application and job source out of the base image. Generate a reusable resolution record, never re-resolve tags per competitor. [mise oci build](https://mise.jdx.dev/cli/oci/build.html) is experimental and requires matching Linux architecture. Keep it optional.
4. **Build one worker protocol.** Crystal CLI owns scheduling, cancellation, concurrency, cache lookup and report submission. A runtime adapter receives a resolved environment, isolated input bundle, limits, run ID and deadline. It must prepare, boot, execute, stream logs, retrieve outputs, cancel and destroy. In a fresh guest, a Python worker loads the selected decorated function from the frozen manifest, verifies the plan identity, hydrates concrete parameters, executes only that body and validates its return. Use a versioned JSON request/result plus files. Separate command exit, test outcome and infrastructure error. Return output digests, sizes, diagnostics and timings. Implement a recording fake adapter for scheduler tests only.
5. **Bind the collector.** Add an optional typed `job` accepting only a DAG whose terminal type is `JUnitReport` to `JUnitCollector` in `manifest/scryr/src/scryr/collectors.py`. Emit a plan reference, never a callable. Reject explicit job plus report path. Keep path and verification fallback behaviour when job is absent. In `crystal/crystal-cli/src/commands/collect.rs` adjust both validation and dispatch. Reuse the parser and submission path in `commands/observations/junit.rs` with the original collector name, manifest ID, observation time and full revision. Keep executable code, secrets and host paths out of pushed diagrams. Prefer a CLI-local plan sidecar generated in memory. Preserve round trips through the editor and existing envelopes.
6. **Define failure semantics.** Valid JUnit with failed assertions is evidence. Let the merge consume it, submit it once, then exit nonzero. A nonzero runner exit with only passing XML is an execution error. Missing or invalid XML, worker crash, schema mismatch and timeout fail the run and block dependent nodes. Never invent passing evidence or submit old XML. A failed upload may retry without re-running tests or duplicating observations. Distinguish `--plan` from `--dry-run`, which executes and parses without persisting.
7. **Publish a local handoff.** Freeze the shared revision, fixtures, architecture-specific image digests, expected report contents, adapter interface, scoring harness and example raw record. Run `mise run verify:manifest`, `mise run verify:test:integration:manifest` and `mise run verify:crystal`. Refresh SDK bundles through repository tasks. If serialized fields reach Map, regenerate affected contracts and test Map and editor. Run `mise run verify` after integration. Preserve unrelated work and do not publish externally as part of this trial.

### Cache contract for every adapter

Scryr owns reuse. A VM snapshot is an optional acceleration experiment and cannot determine correctness.

- Compute a versioned key from the selected function and its referenced helpers/constants, resolved defaults, typed input names and values, normalized input file trees (relative paths, modes and bytes), upstream artifact digests, output schema, declared environment, VM policy, toolchain digest, target OS/architecture and worker version. Include dependency lockfiles when relevant. Never key on timestamps, checkout location, run ID or commit alone. For unknown dependencies require an explicit input or disable caching. Treat ambient time, randomness, secrets and live network calls as non-cacheable unless fully modeled.
- Store verified immutable outputs by content digest, with a separate key-to-result index. Commit atomically after success, deduplicate concurrent identical work, validate reads, rebuild on corruption, and evict unreferenced entries under a size limit. Scope caches by trust boundary. Never cache failures. Keep source files, secret values, volatile logs and credentials out of shared metadata.
- A hit binds the typed outputs without a VM. Record why it hit or missed, the producing revision and original execution time. Never report a reused result as a fresh test. First benchmark each backend in an independent namespace. Only then test cross-host reuse for equivalent Linux ARM64 environments. Require explicit compatibility for kernel-sensitive jobs.
- Stage only declared inputs, the reviewed job code and the worker. No home directory, repository-wide mounts, SSH agent, cloud credentials or runtime socket. Disable external networking for this fixture. Validate paths, symlinks, output sizes and digests outside the guest before import. Clean up after cancellation, host interruption and worker crashes. Document unsupported controls as failures.

## 3. Runtime trials • one thread per candidate

Use the shared fixture and protocol from section 2. Pin each runtime version and document capabilities before coding. First prove one offline worker call can return a file and an exit code on both hosts. Stop that track early if a mandatory capability is missing and record the exact blocker. Never silently substitute a host process or an ordinary container. Each thread owns one adapter, its tests and a results directory. Keep runtime-specific dependencies optional.

### A. SmolVM • disposable machine per job

1. Use the [SmolVM CLI](https://github.com/smol-machines/smolvm) with `machine run --image` for an initial smoke test. Load the pinned OCI image locally. Confirm a way to identify and forcibly stop each running machine. Use named create/start/exec if needed for cancellation.
2. Stage one input directory and an empty output directory per invocation. Use bounded, isolated transfers or mounts, with immutable inputs. Collect the worker receipt and XML before deletion. Test cancellation during boot, concurrent copies of the same image and cleanup of stopped machines.
3. Run section 4. Separately try branching an idle, prewarmed toolchain machine. Check child filesystem independence, unique worker identity and stale state. Test ARM64 Mac-to-Linux checkpoint transfer only as an optional experiment. Record kernel, CPU and version constraints.
4. **Decision** — Does the simple CLI provide reliable lifecycle control? Measure the incremental benefit of branching over cold execution and ordinary Scryr cache hits. Consider the Rust SDK only if it removes a measured bottleneck.

### B. BoxLite • embedded Rust executor

1. Smoke-test the pinned image with the [BoxLite CLI](https://github.com/boxlite-ai/boxlite). Implement the adapter with its Rust SDK behind an optional feature in Crystal. Allocate a unique box per miss, cap resources and avoid persistent default state.
2. Copy inputs into the box, run the same worker, drain both output streams concurrently, copy declared outputs out and explicitly remove the box. Test parent cancellation, stalled output, dropped handles and reopening the runtime after an interrupted run.
3. Run section 4. Separately benchmark cloning an empty prepared box. Verify two clones cannot observe each other's mutable files. Measure bundled binary size, native libraries, macOS signing requirements and runtime initialization cost.
4. **Decision** — Does embedding improve cancellation, observability and deployment enough to justify the dependency footprint? Report one-time initialization separately from per-job work.

### C. krunvm • thin CLI over libkrun

1. Follow [krunvm](https://github.com/libkrun/krunvm) installation guidance on both hosts. Validate Buildah storage and permissions, case sensitivity on macOS, rootless Linux operation and CLI support for unattended execution before writing the adapter.
2. Create a uniquely named VM from the pinned OCI image, stage private input/output volumes, start the worker non-interactively and remove the VM and trial-owned storage. Verify signal propagation and the worker status even when the CLI exits unsuccessfully.
3. Run section 4. Stress concurrent image access and abrupt termination. Inspect storage locks, orphan processes, network defaults and whether output transfer needs writable host shares.
4. **Decision** — Can the CLI meet the same guarantees without maintaining a custom launcher? Count required host setup, privileges and cleanup work.

### D. libkrun • direct integration

1. Use the [libkrun API and examples](https://github.com/libkrun/libkrun). Build a small, separately supervised launcher linked to a pinned libkrun and compatible guest kernel. Keep VM entry and native calls outside the long-lived scheduler.
2. Materialize the shared OCI root filesystem into a disposable copy per job. Configure CPU, RAM, worker command, isolated storage and network policy. Use private directories or a framed channel for requests and results. Reap the launcher on timeout and discard all mutable state.
3. Run section 4. Compare with krunvm and SmolVM to isolate the value of higher-level lifecycle tooling. Account for image extraction, kernel packaging, native library distribution, entitlements, error translation and host upgrades.
4. **Decision** — Is control or performance materially better after charging the maintenance cost of features Scryr now owns? Report launcher code size and platform-specific code separately.

### E. Lima • conventional Linux VM baseline

1. Generate a temporary [Lima VM configuration](https://lima-vm.io/docs/config/vmtype/) from the same declaration. Use VZ on supported Macs and QEMU with hardware acceleration on Linux. Disable [default host mounts](https://lima-vm.io/docs/usage/), automatic forwarding and unrelated provisioning. Pin the boot image.
2. Boot one disposable instance per miss. Transfer the same flattened root filesystem and job bundle, and launch the worker inside that filesystem using a guest-side chroot with only the required guest mounts. Isolate job networking from the VM management channel. Use `limactl shell` and explicit file transfer. Stop and delete the instance.
3. Run section 4. Distinguish outer OS boot and guest staging costs. Separately measure a persistent VM with a fresh filesystem per job. Label its weaker cross-job isolation and exclude it from the fresh-VM ranking.
4. **Decision** — Quantify how much a general-purpose Linux guest costs and whether its debugging tools or compatibility address a concrete failure in the other trials.

### F. Firecracker • Linux cloud comparator

1. Follow [Firecracker's getting-started guide](https://github.com/firecracker-microvm/firecracker/blob/main/docs/getting-started.md) on a KVM-capable Linux host. Pin the guest kernel and convert the shared root filesystem to a bootable block image. Record conversion time, required privileges and image size.
2. Start a supervised VMM per job with private API socket, read-only root, separate input and writable scratch/output storage, no external NIC and a minimal init that starts the worker. Transport results via vsock or a bounded file protocol. Use the jailer where supported and verify cleanup of processes, sockets, disks and cgroups.
3. Run section 4 on Linux. Test optional restored clean snapshots separately. Mark native macOS unsupported. A Mac client delegating to a remote Linux runner measures remote execution only. Do not score it as local execution.
4. **Decision** — Would the cloud throughput or operating cost justify a second backend? Firecracker cannot win the single-runtime Mac and Linux requirement.

## 4. Common test and scoring protocol

**Hosts.** Use the same Apple Silicon Mac and the same Linux ARM64 cloud host with accessible /dev/kvm across candidates. Record CPU, RAM, host OS, kernel, storage, virtualization mode, runtime version, image digest and test revision. If only x86_64 Linux is available, build a separate native image and report it as a separate architecture. Mark unavailable hosts untested. Do not infer results from vendor claims.

**Operator interface to implement.** Run the same commands in a clean fixture checkout on each host, with only the runtime selector changing. The selector is a proposed CLI override for the trial. Normal authors never maintain one graph per target.

```sh
scryr collect web-integration --plan
scryr collect web-integration --runtime smolvm --dry-run
scryr collect web-integration --runtime smolvm --git-commit-sha "$(git rev-parse HEAD)"
```

Use a disposable local Scryr endpoint with the diagram pushed at the same revision for the last command. Verify the stored observation and Tests card. Keep external publication and live production data out of the benchmark.

### Mandatory checks

| Exercise on the four-node graph | Expected evidence |
|---|---|
| Plan twice and switch runtime | Identical graph and schemas, no guest starts or job side effects |
| Type mismatch, cycle, absent source | Precise diagnostic before any guest starts |
| Empty result cache | Four misses, one build, two overlapping test guests, one merge, one report |
| Repeat unchanged | One build hit, three new guests, one fresh report |
| Edit just one test | Build hits, both uncached test jobs run, only edited suite changes behavior |
| Edit service, build helper, tool pin or architecture | Build misses, test jobs receive the correct new artifact |
| Edit unrelated README or move checkout | Build still hits |
| Two identical simultaneous requests | One build execution, independent fresh test runs and private outputs |
| Corrupt a cache blob | Reject and rebuild, never pass damaged bytes downstream |
| Assertion fails in one branch | Other branch completes, merged XML retains failure, one failed observation and nonzero CLI exit |
| Invalid XML, wrong output type or crashed worker | No misleading report, dependent nodes blocked, useful diagnostics |
| Timeout, cancel, kill and restart | No leaked guests, stale locks or partial hits after recovery |
| Attempt undeclared reads, output escape or network access | Blocked, no access to host credentials or another job's scratch space |
| Existing path-based JUnit collector | Same behaviour as before, no VM required |

Add an independent cacheable consumer of the build in a scheduler test. Force an upstream rerun with identical output bytes and verify downstream reuse. Change the bytes and verify invalidation. The uncached JUnit branches alone cannot demonstrate this distinction.

**Measurements.** Fix two execution slots, two vCPUs and 2 GiB per guest. Time installation and the first uncached image pull separately. Preload images, then run 20 paired cold-result-cache and warm-result-cache trials per host, rotating candidate order. Reset only trial-owned result data between pairs. Keep optional cloning, pooling and checkpoints off. Measure end-to-end time from CLI start through local report normalization, with submission latency recorded separately. Include planning, queue, boot to worker-ready, input staging, job time, output transfer, teardown, CPU time, peak host memory, disk growth and bytes transferred. Record failed runs instead of discarding them. Compare within a host.

**Results.** Return raw JSONL with one record per invocation and a run summary, logs for failures, exact reproduction commands, implementation revision and any deviations. Use this table once per host. Durations are milliseconds. Report observed p50 and p95 with sample counts. Repeat close results with more trials.

| Runtime + version | Gates passed | Cold p50/p95 | Warm p50/p95 | Boot p95 | Peak MiB | Failures/leaks | Setup steps | Adapter LOC |
|---|---|---|---|---|---|---|---|---|
| Pending trial | — | — | — | — | — | — | — | — |

**Selection rule.** Require correct reports, cache behavior, isolation, cancellation and cleanup on both hosts for the primary runtime. Rank eligible candidates by warm and cold p95 on each host, then peak memory and operational burden. Treat differences under 10% as a tentative tie and prefer the simpler deployment unless repeated measurements separate them. Report a Linux-only recommendation separately. If no candidate passes, identify the failed requirement and keep the decision open.

## 5. Prompts for the next threads

**Shared implementation first**

> Read MICROVM-BAKEOFF.md in the Scryr checkout. Implement sections 1 and 2 and the reusable harness from section 4. Use a recording adapter for contract tests. Deliver the typed index.scry fixture, compiled plan, worker, cache, collector integration, adapter contract, verification results and reproducible handoff. Leave real runtime selection open. Do not alter unrelated work.

**Then one trial per thread**

> Read MICROVM-BAKEOFF.md and use the shared implementation revision and fixture. Implement only section 3 candidate A (SmolVM). Run the section 4 protocol on each available authorized host. Keep the fixture, cache policy and scheduler unchanged. Report missing access explicitly. Return reproduction steps, raw measurements, gate failures, integration costs and a recommendation. Do not provision paid infrastructure or publish results externally.

Substitute B (BoxLite), C (krunvm), D (libkrun), E (Lima) or F (Firecracker) in the second prompt. Share this document and the same baseline revision with each checkout. An uncommitted file in one working directory will not automatically appear in a new worktree.

**Comparison thread**

> Read MICROVM-BAKEOFF.md and the six trial reports. Check baseline revisions, fixture digests, host equivalence, cache state, sample counts and isolation before comparing. Exclude incomplete or incompatible runs from ranking and name the missing evidence. Apply section 4, recommend one primary runtime if eligible, and quantify any case for a separate Linux backend. Return the raw result paths and the most important remaining uncertainty.
