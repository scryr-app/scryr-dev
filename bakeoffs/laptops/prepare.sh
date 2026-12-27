#!/usr/bin/env bash
# Run at the root of a dedicated benchmark clone.
set -euo pipefail
root=$PWD
work=$root/.cache/laptops
mkdir -p "$work"
export PYTHONPATH="$root/manifest/scryr/src"
uv venv --allow-existing --python 3.14 "$work/env"
py=$work/env/bin/python
uv pip install --python "$py" pydantic==2.14.1
checkout() {
    local dir="$work/$1" ref=$2
    if [[ ! -d "$dir/.git" ]]; then
        git clone --quiet --single-branch --branch "$1" https://github.com/scryr-app/ex-northwind-commerce.git "$dir"
        git -C "$dir" checkout --quiet --detach "$ref"
    fi
    [[ $(git -C "$dir" rev-parse HEAD) == "$ref" && -z $(git -C "$dir" status --porcelain --untracked-files=no) ]] || exit 1
    (cd "$dir" && "$py" ci/test_pipeline.py && "$py" ci/run.py --plan > "$work/$1.json")
}
checkout smolvm c55d03b8cf79a998119ac0cc81dc88d6e673be1c
checkout boxlite 5c969db99e925a19757061f07531e9aff52eda00
cmp "$work/smolvm.json" "$work/boxlite.json"
if [[ ${1:-} == --plans-only ]]; then exit 0; fi
case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) platform=darwin-arm64 ;;
    Linux-x86_64) platform=linux-x86_64 ;;
    Linux-aarch64) platform=linux-arm64 ;;
    *) echo "No matching SDK assets" >&2; exit 1 ;;
esac
rustup toolchain install 1.100.1 --profile minimal
cargo +1.100.1 build --release --locked --manifest-path crystal/Cargo.toml -p crystal-cli --features boxlite-bakeoff --bin scryr --target-dir "$root/crystal/target"
docker build -t scryr-smolvm:228 -f "$work/boxlite/ci/worker.Dockerfile" .
(cd "$work/boxlite" && "$py" ci/run.py --build-image)
tar -tf "$work/boxlite/.scryr/northwind-ci/northwind.tar" index.json oci-layout
export TRIVY_CACHE_DIR="$work/trivy"
trivy --version | grep -F '0.76.2'
trivy image --download-db-only
mkdir -p "$work/sdk"
(
    cd "$work/sdk"
    archive="smolvm-1.42.0-$platform.tar.gz"
    gh release download v1.42.0 -R smol-machines/smolvm -p "$archive" -p checksums.sha256 --clobber
    grep -F " $archive" checksums.sha256 | shasum -a 256 -c -
    tar -xzf "$archive" --strip-components=1
)
bash trials/smolvm/sdk/build.sh "$work/sdk"
