"""Execute one declared job from the frozen, trusted manifest inside Linux."""

import hashlib
import json
import os
import time
from pathlib import Path
from typing import get_type_hints

from scryr.jobs import DirectoryArtifact, JUnitReport
from scryr.jobs.plan import compile_plan, load_manifest

INPUT = Path("/inputs")
OUTPUT = Path("/outputs")


def digest(path: Path) -> tuple[str, int]:
    if path.is_file():
        data = path.read_bytes()
        return hashlib.sha256(data).hexdigest(), len(data)
    combined = hashlib.sha256()
    size = 0
    for item in sorted(path.rglob("*"), key=lambda p: p.relative_to(path).as_posix()):
        if item.is_symlink():
            raise ValueError("symlink in output")
        if item.is_file():
            data = item.read_bytes()
            size += len(data)
            combined.update(item.relative_to(path).as_posix().encode() + b"\0")
            combined.update(hashlib.sha256(data).digest())
    return combined.hexdigest(), size


def main() -> None:
    request = json.loads((INPUT / "request.json").read_bytes())
    manifest = INPUT / "index.scry"
    if request["version"] != 1 or digest(manifest)[0] != request["manifest_sha256"]:
        raise ValueError("worker protocol or manifest mismatch")
    namespace = load_manifest(manifest)
    plan = compile_plan(namespace, request["collector"])
    node = next(n for n in plan["nodes"] if n["id"] == request["id"])
    if (
        node["function"] != request["function"]
        or node["inputs"].keys() != request["inputs"].keys()
    ):
        raise ValueError("worker plan mismatch")
    function = namespace[node["function"]]
    hints = get_type_hints(function)
    args = {}
    for name, binding in request["inputs"].items():
        kind = hints[name]
        if "value" in binding:
            if type(binding["value"]) is not kind:
                raise TypeError(name)
            args[name] = binding["value"]
            continue
        path = (INPUT / binding["path"]).resolve(strict=True)
        if not path.is_relative_to(INPUT) or path.is_dir() != issubclass(
            kind, DirectoryArtifact
        ):
            raise ValueError(name)
        if kind is Path:
            args[name] = path
        elif kind is JUnitReport:
            args[name] = kind(path=path, exit_code=binding["exit_code"])
        else:
            args[name] = kind(path=path)
    os.environ["SCRYR_JOB_OUTPUT"] = str(OUTPUT)
    start = time.monotonic_ns()
    result = function(**args)
    elapsed = (time.monotonic_ns() - start) / 1e6
    if type(result) is not hints["return"]:
        raise TypeError("job returned the wrong type")
    path = result.path
    if path.is_symlink() or not path.resolve(strict=True).is_relative_to(OUTPUT):
        raise ValueError("output escape")
    if path.is_dir() != isinstance(result, DirectoryArtifact):
        raise ValueError("wrong output kind")
    sha, size = digest(path)
    receipt = {
        "version": 1,
        "path": str(path.relative_to(OUTPUT)),
        "exit_code": getattr(result, "exit_code", 0),
        "sha256": sha,
        "size": size,
    }
    (OUTPUT / "result.json").write_text(json.dumps(receipt))
    print("scryr-job", json.dumps({"phase": "body", "id": node["id"], "ms": elapsed}))


if __name__ == "__main__":
    main()
