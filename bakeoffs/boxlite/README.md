# BoxLite bakeoff

[Scryr issue #229](https://github.com/scryr-app/scryr-dev/issues/229) tracks candidate B in
[MICROVM-BAKEOFF.md](../../MICROVM-BAKEOFF.md). The worktree starts at Scryr revision
`b5e94e7444ce4c6befb32c485cd19eca10345c87`.

## Northwind release rehearsal

The [Northwind boxlite branch](https://github.com/scryr-app/ex-northwind-commerce/tree/boxlite/ci)
runs the full 24-job graph through the Scryr scheduler and the embedded BoxLite SDK.
The four-node results below describe the earlier standalone experiment.

For a fresh Apple Silicon checkout, follow Northwind's CLI build steps first.
Then, from this Scryr checkout, run the following with Docker running and
the GitHub CLI available to download mise.

```sh
manifest/.venv/bin/python trials/smolvm/resolve.py
```

This builds the shared ARM64 base image `scryr-smolvm:228` with the
[guest worker](../../trials/smolvm/guest.py) used by both runtimes.
Continue with the image build in Northwind. For a matched run, reuse one
Northwind archive and its digest across the two checkouts.

## Apple Silicon smoke result

BoxLite 0.17.1 ran a Python 3.14.6 worker with 2 vCPUs, 2 GiB RAM, and
`--network disabled` on an Apple M1 Pro with 16 GiB RAM, macOS 27.2.1
(26B131), Darwin 27.2.0, and Hypervisor.framework. The trial used local storage
on the Mac's data volume and fresh state under `/private/tmp`.

- The guest read a copied input and wrote a result. The host verified the
  returned bytes, stdout, stderr, and exit status 23.
- A TCP connection over guest loopback succeeded. The guest had `lo` and
  `dummy0`, and a connection attempt to the reserved address `192.0.2.1`
  returned `ENETUNREACH`. The box used no host mounts or published ports.
- A second guest acknowledged worker startup. Killing its attached CLI
  returned 137 on the host. A fresh CLI process force-removed the guest.
  Reopening the runtime listed zero boxes, and a process check found no
  trial shims.
- The initial copy to guest `/tmp` failed because that path is a mount.
  Copying via `/workspace` worked. The initial network assertion expected
  only `lo` and failed on the dummy interface. The final check requires a
  successful loopback connection and an unreachable non-loopback route.
- An attached CLI held the exclusive runtime-directory lock, which prevented
  a second CLI process from inspecting or removing the box. Recovery
  succeeded after the attached process exited. This is a CLI observation.
  Cancellation through an embedded Rust runtime still needs testing.

[Passing smoke log](macos-arm64-smoke.txt) ·
[Copy failure](macos-arm64-tmp-mount.txt) ·
[Interface check failure](macos-arm64-dummy-interface.txt) ·
[Runtime lock failure](macos-arm64-runtime-lock.txt)

| macOS CLI smoke measurement | Observed ms |
| --- | ---: |
| Image pull into fresh trial state | 1732 |
| First start in that state | 4571 |
| Second start in that state | 225 |
| Force-remove after interrupting the CLI | 192 |

Each measurement has one sample and includes its CLI invocation. The first
start can include runtime initialization. Initialization was not isolated.
The unpacked macOS CLI was 88,458,176 bytes. Its extracted shim was 21,335,440
bytes and carried the Hypervisor.framework and disable-library-validation
entitlements. The shipped artifacts booted without a local signing step.
These are CLI packaging observations. The incremental Crystal binary size,
linkage, and signing requirements remain unmeasured.

## Reproduce

Download the matching CLI archive from the
[BoxLite v0.17.1 release](https://github.com/boxlite-ai/boxlite/releases/tag/v0.17.1)
and verify its SHA-256 before extracting it.

| ARM64 host | Archive SHA-256 |
| --- | --- |
| macOS | `f35e706737401d5ae4b875ed5c98b40a8f9eaefcf9b9de0474093ce1222b7b9a` |
| Linux | `f19825bbc455fc493d3924ce6cc5a783d8a3e450770b267e07bf7013a83b7fe0` |

From the worktree root, run the smoke with an absolute path to the extracted CLI.

```sh
state=$(mktemp -d)
bash bakeoffs/boxlite/smoke.sh /absolute/path/to/boxlite "$state"
```

The script preloads the ARM64 Python slim Bookworm image pinned by manifest
digest in the script. The CLI reported image digest
`sha256:54b364636d368cc1553b320e0ac5cbe30f028aa5828f5f70dce370b8e063b2e6`.
The temporary state retains the image and runtime cache for inspection.
The preload uses the host network. The guests run with networking disabled.

## Embedded SDK four-node workload

The opt-in `boxlite-bakeoff` Crystal example embeds BoxLite 0.17.1. It uses one
private runtime per invocation and a new guest per executed job. The build
bundles the TypeScript HTTP service. Two concurrent guests start the service
on loopback and each return JUnit. A fourth guest merges the two suites.
The harness validates suite names, assertion counts, and worker statuses on
the host. The warm half of each pair retains that pair's build bytes in
memory and starts three new guests.

The pinned ARM64 OCI layout used Python 3.14.6, Node 26.15.0, and esbuild
0.25.12. The builder verified all three with build networking disabled and
the benchmark loaded the OCI layout locally. The measured OCI manifest
digest was `sha256:a906105868e8bd7a4fda679b94690297d24ff04fa6afa8ab4222bba15ce9feaf`.
The image contains the toolchain. The harness copies in the fixture and
worker for each guest. The pinned base and tool inputs are in
[prepare-image.sh](prepare-image.sh).

### Mac measurements

| Runtime | Cold p50/p95 | Warm p50/p95 | Boot p95 | Peak RSS reported by time | Failed measured runs / guests left |
| --- | ---: | ---: | ---: | ---: | ---: |
| BoxLite SDK 0.17.1, first run | 1,448 / 2,270 ms | 1,028 / 1,455 ms | 401 ms | 343 MiB | 0 / 0 |
| BoxLite SDK 0.17.1, confirmation | 1,386 / 2,353 ms | 988 / 1,483 ms | 372 ms | 343 MiB | 0 / 0 |

Each measurement set used 20 cold/warm pairs, 140 guests, and two execution
slots. Both test bodies overlapped in every run across both sets. First-use
preload, boot, build, and teardown took 8,748 ms initially and 10,530 ms in
the confirmation. Runtime construction took 21 and 23 ms. Staging p95 was
17 and 18 ms. The measured run interval started at the build lookup or execution and ended after the merged
report was validated. It includes execution and guest removal. The process
initialization and first use were recorded separately. Start timings measure
the SDK start call. The RSS figure is what `/usr/bin/time -l` reported for the
invocation. Aggregate simultaneous guest and controller RSS was not sampled.

[Initial records](results/mac-sdk-pairs.jsonl) ·
[Initial resource counters](results/mac-sdk-resource.txt) ·
[Confirmation records](results/mac-sdk-confirmation.jsonl) ·
[Confirmation resource counters](results/mac-sdk-confirmation-resource.txt) ·
[Failing assertion run](results/mac-sdk-failure.jsonl)

An intentional failing API assertion produced nonzero worker and controller
statuses. The health suite still passed, and the merged XML retained both
suites and the original failure. The failed report stayed local.

### SDK lifecycle and packaging

| Exercise | Mac result |
| --- | --- |
| Parent SIGINT while the worker sleeps | Direct SDK kill returned guest status −9 in 1 ms. Cleanup and reopening both reported zero boxes. |
| Large stdout and stderr | A worker wrote 256 KiB to each stream. The example drained both and retained 32 KiB per stream. |
| Dropped box handle | Reacquired the box by ID before boot. A stopped box also required a fresh handle before restarting. |
| Malformed JUnit | The controller rejected the truncated XML before starting merge and produced zero collected reports. |
| Clone isolation | Two clones had distinct IDs. Each could write its own marker and neither marker appeared in the other clone or the parent. |

Three repeat probes passed. Each allocated two clones in 19–30 ms and
booted both in 203–296 ms. Preparing the parent from fresh runtime state
took 7,958–8,877 ms, including first image use. The clone probe excludes job
staging and execution. Retaining the parent on stop required explicit SDK
configuration. The data supports the isolation check and leaves the
incremental speedup for the full workload open.

The debug Crystal example binary was 72,342,208 bytes and linked only to
macOS system libraries and frameworks. It was ad hoc signed by the toolchain.
The release SDK supplied the guest and signed hypervisor shim payloads, so
this example booted without a manual signing step. Production binary size
and distribution remain open. The default Crystal dependency tree excluded
BoxLite. Adding the optional dependency changed the workspace lock for
`generic-array` and `zstd-sys`.

[Interrupt](results/mac-sdk-interrupt.jsonl) ·
[Large streams](results/mac-sdk-streams.jsonl) ·
[Malformed JUnit](results/mac-sdk-malformed-junit.jsonl) ·
[Clone repeats](results/mac-sdk-clone-repeats.jsonl)

### Reproduce the embedded trial

Use Apple Silicon, an ARM64 Linux Docker builder with the OCI exporter, Rust
from `mise.toml`, and `protoc` on the build PATH. This run used protoc 33.5
from the [protobuf release](https://github.com/protocolbuffers/protobuf/releases/tag/v33.5).
The macOS ARM64 protoc archive SHA-256 was
`7084c6482e3bb416a33fe2162ba566711773b842e6953bf6cb181647b9ef57c0`.

```sh
mkdir -p .cache/boxlite
bash bakeoffs/boxlite/prepare-image.sh .cache/boxlite/toolchain-oci
cargo build --locked --manifest-path crystal/Cargo.toml -p crystal-cli \
  --example boxlite-bakeoff --features boxlite-bakeoff
/usr/bin/time -l crystal/target/debug/examples/boxlite-bakeoff \
  .cache/boxlite/toolchain-oci bakeoffs/boxlite/fixture --pairs 20 > /tmp/boxlite-pairs.jsonl
python3 bakeoffs/boxlite/summarize.py /tmp/boxlite-pairs.jsonl
```

Run the same example with `--failing` for intentional failed JUnit and
`--probe clone` or `--probe streams` for isolated lifecycle checks. To test
parent interruption, launch the example with `--probe interrupt`, wait for
the `interrupt_ready` event, and send SIGINT to the example process.
The example handles guest teardown and verifies the reopened inventory.

## Scope of the original four-node trial

Linux KVM measurements are out of scope. The shared section 2 Scryr job
SDK, AST compiler, worker protocol, cache, adapter contract, and resolved
image were absent from the baseline. The measured executable is a
feature-gated Crystal example with a dedicated, trusted fixture. It
demonstrates backend execution, fan-out, fan-in, build reuse within a
pair, and local JUnit handling. Validating `scryr collect`, persisted
observation submission, the Tests card, and shared cache invalidation,
deduplication, and corruption requires the §2 handoff. These are Mac
prototype timings. The common section 4 benchmark remains pending.

Keep BoxLite as a viable Mac candidate. The current evidence supports
embedding for controlled guest execution and direct lifecycle handling.
It leaves Scryr collector integration, production distribution cost,
and comparisons against another runtime on the shared workload open.

`mise run verify:crystal` and feature-specific Clippy passed. The final
confirmation command completed with an empty inventory before and after
reopening the runtime.
