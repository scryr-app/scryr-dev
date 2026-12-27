# Windows 11 benchmark and reports

Each uploaded run appears in a new folder here. Open its README for the summary and raw.jsonl for individual measurements. [Shared protocol and scoring](../../README.md) · [Hosted Actions baseline](../github/README.md)

## Set up Windows 11

In PowerShell, run `wsl --list --verbose` and confirm Ubuntu is using version 2. Open the Ubuntu shell with `wsl -d Ubuntu` and run `cd ~`. Run all remaining commands inside Ubuntu. Keep the clone on the Linux filesystem, outside /mnt/c. Enable Docker integration for this distribution if using Docker Desktop.

This measures WSL2. Record the Windows build, WSL version and any WSL CPU or RAM limits in your report. Nested virtualization must be available to the guest.

Install the build dependencies in Ubuntu and check the sandbox.

```bash
sudo apt update
sudo apt install build-essential pkg-config libssl-dev libseccomp-dev protobuf-compiler clang cmake perl bubblewrap patch
bwrap --unshare-user --ro-bind / / -- /usr/bin/true
```

The probe must be able to create a VM through `/dev/kvm`. If the sandbox or KVM is unavailable, record the failure and skip the timed runs.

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

Replace the placeholder with the **last directory name** printed by the measurement command, starting with `windows11-wsl2-`. Use the probe ID only when reporting a blocker. Record power mode, setup duration and interruptions in the local README. Check the files for private details.

```bash
run=REPLACE_WITH_RUN_ID
ls -lh ".cache/laptops/reports/$run"
cat ".cache/laptops/reports/$run/README.md"
```

After review, push the summary, host metadata, raw measurements and compiled plan when available.

```bash
bash bakeoffs/laptops/upload.sh "$run"
git pull --ff-only
ls "bakeoffs/laptops/results/windows-11/$run"
```

The uploader targets `benchmark-laptop-reports`. If another laptop pushes at the same time and Git rejects the update, retry the upload. Existing runs are preserved.
