#!/usr/bin/env bash
# SmolVM and Scryr require incompatible libsqlite3-sys versions. Build the
# SDK host with the pinned upstream workspace and its own dependency lock.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=${1:?pass the unpacked SmolVM runtime asset directory}
src=$(mktemp -d)
trap 'rm -rf "$src"' EXIT
rev=e8dd242ca5663528ef929b30af9cd534ba831f95 # v1.42.0
git init -q "$src"
git -C "$src" fetch --depth=1 https://github.com/smol-machines/smolvm.git "$rev"
git -C "$src" checkout -q FETCH_HEAD -- Cargo.toml Cargo.lock build.rs src crates vendor assets docs scripts examples tests README.md LICENSE
patch -d "$src" -p1 < "$here/seed.patch"
mkdir -p "$src/src/bin"
cp "$here/worker.rs" "$src/src/bin/scryr-smol-worker.rs"
if [[ $(uname) == Darwin ]]; then
    export LIBKRUN_BUNDLE="$(cd "$out/lib" && pwd)"
fi
target=${CARGO_TARGET_DIR:-$src/target}
CARGO_TARGET_DIR="$target" CARGO_PROFILE_RELEASE_LTO=false CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 \
    cargo +1.100.1 build --release --locked --manifest-path "$src/Cargo.toml" --bin scryr-smol-worker
install -m 755 "$target/release/scryr-smol-worker" "$out/scryr-smol-worker"
if [[ $(uname) == Darwin ]]; then
    git -C "$src" checkout FETCH_HEAD -- smolvm.entitlements
    codesign --force --sign - --entitlements "$src/smolvm.entitlements" "$out/scryr-smol-worker"
fi
