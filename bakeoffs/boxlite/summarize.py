"""Validate and summarize a successful BoxLite paired-run JSONL file."""

import json
import math
import sys
from collections import Counter
from pathlib import Path


def percentile(samples: list[int], fraction: float) -> int:
    """Use the nearest-rank percentile."""
    return sorted(samples)[math.ceil(len(samples) * fraction) - 1]


def main(path: Path) -> None:
    """Check the observed graph shape and report timing distributions."""
    records = [json.loads(line) for line in path.read_text().splitlines()]
    runs = [record for record in records if record["event"] == "run"]
    jobs = [record for record in records if record["event"] == "job"]
    workers = [record for record in records if record["event"] == "worker"]

    def require(condition: bool, message: str) -> None:
        if not condition:
            raise ValueError(message)

    require(len(runs) == 40, f"expected 40 paired run records, got {len(runs)}")
    require(not any(record["event"] == "error" for record in records), "failed run")
    require(
        all(not job["error"] and not job["cleanup_error"] for job in jobs),
        "job or cleanup error",
    )
    require(
        [record["boxes"] for record in records if record["event"] == "inventory"] == [0],
        "expected an empty inventory after the run",
    )
    require(len({job["box"] for job in jobs}) == len(jobs), "reused a guest identity")

    counts = Counter((job["pair"], job["mode"], job["job"]) for job in jobs)
    for run in runs:
        pair, mode = run["pair"], run["mode"]
        require(run["tests"] == 2 and run["failures"] == 0, "incorrect JUnit totals")
        for job in ("build", "api", "health", "merge"):
            expected = int(job != "build" or mode == "cold")
            require(counts[pair, mode, job] == expected, f"wrong count for {pair=} {mode=} {job=}")

    for mode in ("cold", "warm"):
        group = [run for run in runs if run["mode"] == mode]
        require({run["pair"] for run in group} == set(range(20)), f"wrong {mode} pair IDs")
        times = [run["elapsed_ms"] for run in group]
        overlap = sum(run["overlapping_workers"] for run in group)
        print(
            f"{mode}: n={len(times)}, p50={percentile(times, 0.5)} ms, "
            f"p95={percentile(times, 0.95)} ms, overlapping test bodies={overlap}/{len(group)}"
        )

    scored = [record for record in workers if record["mode"] in {"cold", "warm"}]
    require(len(scored) == 140, f"expected 140 measured guests, got {len(scored)}")
    for label, key in (("boot", "boot_ms"), ("staging", "stage_ms")):
        samples = [record[key] for record in scored]
        print(f"{label}: n={len(samples)}, p95={percentile(samples, 0.95)} ms")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
