"""Paired Northwind laptop trials. Only structured measurements leave local scratch."""

import argparse
import hashlib
import json
import os
import platform
import shutil
import signal
import statistics
import subprocess
import tempfile
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / ".cache/laptops"
RESULTS = Path(__file__).parent / "results"
CLI = ROOT / "crystal/target/release/scryr"
WORKER = WORK / "sdk/scryr-smol-worker"
IMAGE = WORK / "boxlite/.scryr/northwind-ci/northwind.tar"
PYTHON = WORK / "env/bin/python"
REFS = {
    "smolvm": "c55d03b8cf79a998119ac0cc81dc88d6e673be1c",
    "boxlite": "5c969db99e925a19757061f07531e9aff52eda00",
}


def output(*args: str, cwd: Path = ROOT) -> str:
    return subprocess.check_output(args, cwd=cwd, text=True).strip()


def digest(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def host() -> dict:
    system = platform.system()
    label = system.lower()
    cpu = platform.machine()
    ram = None
    issues = []
    if system == "Linux":
        import fcntl

        label = "windows11-wsl2" if "microsoft" in platform.release().lower() else "linux"
        cpu = next(
            (
                s.split(":", 1)[1].strip()
                for s in Path("/proc/cpuinfo").read_text().splitlines()
                if s.startswith("model name")
            ),
            cpu,
        )
        ram = int(Path("/proc/meminfo").read_text().split()[1]) // 1024
        try:
            with open("/dev/kvm", "r+b", buffering=0) as kvm:
                os.close(fcntl.ioctl(kvm, 0xAE01, 0))
        except OSError as exc:
            issues.append(f"KVM_CREATE_VM failed (errno {exc.errno})")
    elif system == "Darwin":
        label = "macos"
        cpu = output("sysctl", "-n", "machdep.cpu.brand_string")
        ram = int(output("sysctl", "-n", "hw.memsize")) // 1048576
        if platform.machine() != "arm64" or output("sysctl", "-n", "kern.hv_support") != "1":
            issues.append("Requires Apple Silicon with hypervisor support")
    else:
        issues.append("Use Ubuntu in WSL2 for Windows 11")
    return {
        "label": label,
        "kernel": platform.release(),
        "arch": platform.machine(),
        "cpu": cpu,
        "os_version": platform.mac_ver()[0]
        if system == "Darwin"
        else platform.freedesktop_os_release()["PRETTY_NAME"]
        if system == "Linux"
        else platform.version(),
        "logical_cpus": os.cpu_count(),
        "ram_mib": ram,
        "issues": issues,
    }


def validate(row: dict, plan: dict, report: dict) -> None:
    events = row["events"]
    jobs = [e for e in events if e["phase"] == "job"]
    expected = (
        {n["id"] for n in plan["nodes"] if n["cache"] == "auto"} if row["mode"] == "warm" else set()
    )
    hits = {j["id"] for j in jobs if j["cache"] == "hit"}
    if (
        len(jobs) != 24
        or {j["id"] for j in jobs} != {n["id"] for n in plan["nodes"]}
        or hits != expected
    ):
        raise ValueError("graph or cache mismatch")

    def machines(phase: str) -> list:
        return sorted(e["machine"] for e in events if e["phase"] == phase and e["status"] == 0)

    starts = machines("start")
    if (
        len(starts) != 24 - len(hits)
        or len(set(starts)) != len(starts)
        or starts != machines("delete")
    ):
        raise ValueError("guest lifecycle mismatch")
    if row["backend"] == "boxlite" and [
        e["boxes"] for e in events if e["phase"] == "inventory"
    ] != [0]:
        raise ValueError("inventory mismatch")
    cases = sorted([c["suite"], c["name"], c["status"]] for c in report["data"]["cases"])
    failed = sum(c[2] in ("failed", "error") for c in cases)
    if report["scope"] != "northwind-ci" or not cases or row["exit"] != int(bool(failed)):
        raise ValueError("report or exit mismatch")
    row.update(
        cases=cases,
        failed=failed,
        hits=len(hits),
        guests=len(starts),
        scheduler_ms=max(j["end_ms"] for j in jobs),
        status="gate-failed" if failed else "passed",
    )


def measure(
    backend: str, mode: str, pair: int, scratch: Path, state: Path, meta: dict, plan: dict
) -> dict:
    name = f"{backend}-{pair}-{mode}"
    print(name, flush=True)
    prefix = "SCRYR_" + backend.upper()
    cache = scratch / f"{backend}-{pair}"
    env = {
        **os.environ,
        "PYTHONPATH": str(ROOT / "manifest/scryr/src"),
        "SCRYR_CLI": str(CLI),
        "SCRYR_SMOLVM_WORKER": str(WORKER),
        "SCRYR_JOB_CACHE": str(cache),
        "TRIVY_CACHE_DIR": str(WORK / "trivy"),
        prefix + "_IMAGE": str(IMAGE),
        prefix + "_SHA256": meta["image_sha256"],
        prefix + "_STATE": str(state),
    }
    row = {
        "backend": backend,
        "mode": mode,
        "pair": pair,
        "started_at": datetime.now(UTC).isoformat(),
        "status": "invalid",
        "events": [],
    }
    import resource

    before = resource.getrusage(resource.RUSAGE_CHILDREN)
    start = time.monotonic_ns()
    proc = subprocess.Popen(
        [PYTHON, "ci/run.py"],
        cwd=WORK / backend,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        start_new_session=True,
    )
    try:
        stdout, stderr = proc.communicate(timeout=1800)
    except (subprocess.TimeoutExpired, KeyboardInterrupt) as exc:
        os.killpg(proc.pid, signal.SIGKILL)
        stdout, stderr = proc.communicate()
        if isinstance(exc, KeyboardInterrupt):
            raise
        row["error"] = "timeout"
    row.update(wall_ms=(time.monotonic_ns() - start) // 1000000, exit=proc.returncode)
    after = resource.getrusage(resource.RUSAGE_CHILDREN)
    row.update(
        user_cpu_s=after.ru_utime - before.ru_utime, system_cpu_s=after.ru_stime - before.ru_stime
    )
    (scratch / f"{name}.log").write_bytes(stderr)
    (scratch / f"{name}.json").write_bytes(stdout)
    try:
        for line in stderr.splitlines():
            if line.startswith(b"scryr-job "):
                event = json.loads(line[10:])
                if "key" in event:
                    event["cache_sha256"] = event.pop("key")
                row["events"].append(event)
        validate(row, plan, json.loads(stdout)["report"])
    except (KeyError, ValueError, TypeError) as exc:
        row.setdefault("error", str(exc) if type(exc) is ValueError else type(exc).__name__)
    return row


def save(folder: Path, meta: dict, rows: list) -> None:
    (folder / "host.json").write_text(json.dumps(meta, indent=2) + "\n")
    (folder / "raw.jsonl").write_text("".join(json.dumps(row) + "\n" for row in rows))
    lines = [
        f"# {folder.name}",
        "",
        f"Status · {meta['status']}",
        *meta["issues"],
        "",
        "|Pair|Runtime|Mode|Outcome|Wall ms|Scheduler ms|Hits|VMs|Failed cases|",
        "|---|---|---|---|---:|---:|---:|---:|---:|",
    ]
    for row in rows:
        lines.append(
            "|"
            + "|".join(
                str(row.get(k, "—"))
                for k in (
                    "pair",
                    "backend",
                    "mode",
                    "status",
                    "wall_ms",
                    "scheduler_ms",
                    "hits",
                    "guests",
                    "failed",
                )
            )
            + "|"
        )
    lines.extend(
        [
            "",
            "## Matched successful pairs",
            "",
            "|Mode|Pairs|SmolVM median ms|BoxLite median ms|Median SmolVM / BoxLite|",
            "|---|---:|---:|---:|---:|",
        ]
    )
    for mode in ("cold", "warm"):
        pairs = []
        for i in range(1, meta["repeats"] + 1):
            matched = {
                r["backend"]: r
                for r in rows
                if r["pair"] == i and r["mode"] == mode and r["status"] == "passed"
            }
            if len(matched) == 2 and matched["smolvm"]["cases"] == matched["boxlite"]["cases"]:
                pairs.append(tuple(matched[b]["wall_ms"] for b in REFS))
        if pairs:
            a, b = zip(*pairs)
            lines.append(
                f"|{mode}|{len(pairs)}|{statistics.median(a)}|{statistics.median(b)}|{statistics.median(x / y for x, y in pairs):.3f}|"
            )
        else:
            lines.append(f"|{mode}|0|—|—|—|")
    lines.extend(
        [
            "",
            "[Laptop guide](../README.md) · [Hosted Actions reference](../../github/README.md) · [Protocol](../../../README.md)",
        ]
    )
    (folder / "README.md").write_text("\n".join(lines) + "\n")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--repeats", type=int, default=5)
    parser.add_argument("--probe", action="store_true")
    args = parser.parse_args()
    if args.repeats < 1:
        parser.error("use at least one pair")
    meta = host()
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    run = f"{meta['label']}-{stamp}-{uuid.uuid4().hex[:8]}"
    folder = WORK / "reports" / run
    folder.mkdir(parents=True)
    print(folder, flush=True)
    meta.update(
        schema=1,
        revision=output("git", "rev-parse", "HEAD"),
        refs=REFS,
        repeats=args.repeats,
        status="blocked",
    )
    rows = []
    scratch = WORK / run
    scratch.mkdir(parents=True, mode=0o700)
    try:
        if args.probe:
            meta["status"] = "blocked" if meta["issues"] else "probe"
            print(json.dumps(meta, indent=2))
            return int(bool(meta["issues"]))
        if output(
            "git",
            "status",
            "--porcelain",
            "--untracked-files=no",
            "--",
            "crystal",
            "manifest",
            "trials",
            "bakeoffs/laptops/*.py",
        ):
            meta["issues"].append("Modified benchmark sources")
        for path in (CLI, WORKER, PYTHON, IMAGE, WORK / "trivy/db/trivy.db"):
            if not path.is_file():
                meta["issues"].append(f"Missing {path.name}")
        if not shutil.which("trivy") or not shutil.which("uv"):
            meta["issues"].append("Run with mise for Trivy and uv")
        if meta["issues"]:
            print(meta["issues"])
            return 2
        plans = []
        for backend, ref in REFS.items():
            checkout = WORK / backend
            if output("git", "rev-parse", "HEAD", cwd=checkout) != ref or output(
                "git", "status", "--porcelain", cwd=checkout
            ):
                raise ValueError("Northwind checkout drift")
            plans.append(
                json.loads(
                    subprocess.check_output(
                        [PYTHON, "ci/run.py", "--plan"],
                        cwd=checkout,
                        env={**os.environ, "PYTHONPATH": str(ROOT / "manifest/scryr/src")},
                    )
                )
            )
        plan = plans[0]
        if (
            plan != plans[1]
            or len(plan["nodes"]) != 24
            or sum(n["cache"] == "auto" for n in plan["nodes"]) != 7
        ):
            raise ValueError("Unexpected plans")
        (folder / "plan.json").write_text(json.dumps(plan, indent=2) + "\n")
        meta.update(
            image_sha256=digest(IMAGE),
            cli_sha256=digest(CLI),
            worker_sha256=digest(WORKER),
            db_sha256=digest(WORK / "trivy/db/trivy.db"),
            trivy=output("trivy", "--version").splitlines()[0],
            python=output(str(PYTHON), "--version"),
            status="incomplete",
        )
        states = {b: Path(tempfile.mkdtemp(prefix="nw-", dir="/tmp")).resolve() for b in REFS}
        print("Private runtime directories", states, flush=True)
        disabled = set()
        for i in range(args.repeats + 1):
            for backend in list(REFS)[:: 1 if i % 2 else -1]:
                if backend in disabled:
                    continue
                for mode in ["preload"] if not i else ["cold", "warm"]:
                    row = measure(backend, mode, i, scratch, states[backend], meta, plan)
                    rows.append(row)
                    save(folder, meta, rows)
                    if row["status"] == "invalid":
                        disabled.add(backend)
                        meta["issues"].append(
                            f"{backend} stopped after invalid {mode}. See local log."
                        )
                        break
        for backend, state in states.items():
            if backend not in disabled:
                shutil.rmtree(state)
        if digest(WORK / "trivy/db/trivy.db") != meta["db_sha256"]:
            meta["issues"].append("Scanner database changed. Discard timings.")
            for row in rows:
                row["status"] = "invalid"
        if meta["issues"]:
            return 2
        meta["status"] = "complete"
        return int(any(row["failed"] for row in rows))
    except (OSError, subprocess.CalledProcessError, ValueError) as exc:
        print(exc)
        meta["issues"].append(type(exc).__name__ + " during setup or execution")
        return 2
    finally:
        save(folder, meta, rows)


if __name__ == "__main__":
    raise SystemExit(main())
