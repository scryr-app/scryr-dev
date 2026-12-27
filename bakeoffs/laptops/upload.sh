#!/usr/bin/env bash
# Push only a reviewed result directory, even if other laptops pushed first.
set -euo pipefail
branch=benchmark-laptop-reports
repo=https://github.com/scryr-app/scryr-dev.git
run=${1:?Pass the run directory name printed by bench.py}
[[ "$run" =~ ^(linux|macos|windows11-wsl2|windows)-[0-9]{8}T[0-9]{6}Z-[0-9a-f]{8}$ ]] || exit 2
case "$run" in
    linux-*) laptop=ubuntu ;;
    windows11-wsl2-*|windows-*) laptop=windows-11 ;;
    macos-*) laptop=macos ;;
    *) exit 2 ;;
esac
path="bakeoffs/laptops/results/$laptop/$run"
source_dir=".cache/laptops/reports/$run"
[[ -d "$source_dir" && ! -L "$source_dir" ]] || exit 2
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
git clone --quiet --depth 1 --single-branch --branch "$branch" "$repo" "$tmp"
mkdir "$tmp/$path"
for file in README.md raw.jsonl host.json plan.json; do
    if [[ $file == plan.json && ! -e "$source_dir/$file" ]]; then continue; fi
    [[ -f "$source_dir/$file" && ! -L "$source_dir/$file" ]] || exit 2
    cp "$source_dir/$file" "$tmp/$path/"
done
git -C "$tmp" add -- "$path"
if ! git -C "$tmp" var GIT_AUTHOR_IDENT >/dev/null 2>&1; then
    account=$(gh api user --jq '.login')
    number=$(gh api user --jq '.id')
    export GIT_AUTHOR_NAME="$account" GIT_COMMITTER_NAME="$account"
    export GIT_AUTHOR_EMAIL="$number+$account@users.noreply.github.com"
    export GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"
fi
git -C "$tmp" commit -m "Record Northwind CI trial $run [skip ci]"
git -C "$tmp" push origin "HEAD:refs/heads/$branch"
