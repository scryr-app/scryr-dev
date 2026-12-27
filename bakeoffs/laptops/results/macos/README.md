# macOS benchmark and reports

Each uploaded run appears in a new folder here. Open its README for the summary and raw.jsonl for individual measurements. [Shared protocol and scoring](../../README.md) · [Hosted Actions baseline](../github/README.md)

## Set up macOS

Use a native Apple Silicon terminal. Install Xcode Command Line Tools and protobuf. If using Homebrew, run `brew install protobuf`. Check the architecture and hypervisor before preparing the SDK.

```bash
uname -m
sysctl -n kern.hv_support
protoc --version
```

Expect `arm64` and `1` for the first two checks. Intel Macs and Rosetta sessions cannot run this matched pair. The SDK build ad hoc signs the SmolVM worker. Keep the Mac awake on AC power during the run.

Install Git, [mise](https://mise.jdx.dev/getting-started.html) 2026.9.5 or newer, GitHub CLI, rustup and Docker with a native Linux engine and OCI image store. Use GitHub credentials with read access to both repositories and push access to scryr-dev. Check `gh auth status`, `rustup --version` and `docker info`. The build uses Docker tags `scryr-smolvm:228` and `northwind-scryr:ci`.

## Download and probe

```bash
git clone --single-branch --branch benchmark-laptop-reports https://github.com/scryr-app/scryr-dev.git scryr-laptop
cd scryr-laptop
mise trust
mise run contribute:benchmark:run -- --probe
```

If the probe fails, keep its printed run ID and upload the blocked report below. Otherwise continue from the clone root.

## Prepare and measure

```bash
mise run contribute:benchmark:prepare -- --plans-only
time mise run contribute:benchmark:prepare
mise run contribute:benchmark:run
```

Use AC power and close heavy applications. Preparation builds one shared image. The final command runs preload and five cold/warm pairs per runtime. Keep failed runs. If preparation fails, run the final command to record missing prerequisites and add a sanitized setup note.

## Review and upload

Replace the placeholder with the **last directory name** printed by the measurement command, starting with `macos-`. Use the probe ID only when reporting a blocker. Record power mode, setup duration and interruptions in the local README. Check the files for private details.

```bash
run=REPLACE_WITH_RUN_ID
ls -lh ".cache/laptops/reports/$run"
cat ".cache/laptops/reports/$run/README.md"
```

After review, push the summary, host metadata, raw measurements and compiled plan when available.

```bash
bash bakeoffs/laptops/upload.sh "$run"
git pull --ff-only
ls "bakeoffs/laptops/results/macos/$run"
```

The uploader targets `benchmark-laptop-reports`. If another laptop pushes at the same time and Git rejects the update, retry the upload. Existing runs are preserved.
