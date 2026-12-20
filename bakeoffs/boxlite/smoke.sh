#!/usr/bin/env bash
set -euo pipefail

binary=${1:?Pass the absolute path to the BoxLite 0.17.1 CLI}
state=${2:?Pass an absolute path to an empty trial state directory}
case "$binary:$state" in
    /*:/*) ;;
    *) echo "BoxLite and state paths must be absolute" >&2; exit 2 ;;
esac

script_dir=$(cd "$(dirname "$0")" && pwd)
scratch=$(mktemp -d)
image=docker.io/library/python@sha256:1609c3e634a6ad5b4759f67e34c246640d41858fffde69876245fd26afd632b7
name=
worker_pid=

bl() {
    env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin "$binary" --home "$state" "$@"
}

cleanup() {
    if [[ -n "$worker_pid" ]]; then
        kill -KILL "$worker_pid" 2>/dev/null || true
        wait "$worker_pid" 2>/dev/null || true
    fi
    if [[ -n "$name" ]]; then
        bl rm -f "$name" >&2 || true
    fi
    rm -f "$scratch/input" "$scratch/expected" "$scratch/result" \
        "$scratch/stdout" "$scratch/stderr"
    rmdir "$scratch"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

[[ $(bl --version) == "boxlite 0.17.1" ]]
mkdir -p "$state"
[[ -z $(ls -A "$state") ]] || { echo "Trial state must be empty" >&2; exit 2; }
time bl pull "$image"

start_box() {
    bl create --name "$name" --network disabled --cpus 2 --memory 2048 \
        "$image" sleep infinity
    time bl start "$name"
    bl exec "$name" -- mkdir -p /workspace
    bl cp "$script_dir/worker.py" "$name:/workspace/worker.py"
}

name="scryr-smoke-$$"
start_box
printf 'boxlite smoke\n' > "$scratch/input"
printf 'BOXLITE SMOKE\n' > "$scratch/expected"
bl cp "$scratch/input" "$name:/workspace/worker-input"
status=0
bl exec "$name" -- python /workspace/worker.py > "$scratch/stdout" 2> "$scratch/stderr" || status=$?
cat "$scratch/stdout"
cat "$scratch/stderr" >&2
echo "Worker exit status: $status"
[[ $status == 23 ]]
grep -Fxq "Verified loopback and unreachable non-loopback route" "$scratch/stdout"
grep -Fxq "worker stderr" "$scratch/stderr"
bl cp "$name:/workspace/worker-output" "$scratch/result"
cmp "$scratch/result" "$scratch/expected"
echo "Verified copied output bytes"
bl rm -f "$name"
name=

name="scryr-cancel-$$"
start_box
env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin "$binary" --home "$state" \
    exec "$name" -- python /workspace/worker.py --cancel > "$scratch/stdout" &
worker_pid=$!
ready=false
for ((attempt = 0; attempt < 25; attempt++)); do
    if grep -Fxq "Cancellation worker ready" "$scratch/stdout"; then
        ready=true
        break
    fi
    kill -0 "$worker_pid"
    sleep 0.2
done
[[ $ready == true ]]
cat "$scratch/stdout"
kill -KILL "$worker_pid"
status=0
wait "$worker_pid" 2>/dev/null || status=$?
worker_pid=
echo "Interrupted BoxLite CLI exit status: $status"
[[ $status == 137 ]]
time bl rm -f "$name"
name=
remaining=$(bl list --format json)
echo "Boxes after reopening runtime: $remaining"
[[ $remaining == '[]' ]]
