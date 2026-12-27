"""Import completed Northwind Actions attempts without saving logs or identities."""

import io
import json
import re
import subprocess
import sys
import zipfile
from datetime import datetime
from pathlib import Path

REF = "07054bba6280e752032ee153250ec091d9bd0559"


def fetch(path: str) -> bytes:
    return subprocess.check_output(
        ["gh", "api", f"repos/scryr-app/ex-northwind-commerce/actions/runs/{path}"]
    )


def capture(run: int, attempt: int) -> dict:
    path = f"{run}/attempts/{attempt}"
    info = json.loads(fetch(path))
    if (info["head_sha"], info["path"], info["status"]) != (
        REF,
        ".github/workflows/native-actions.yml",
        "completed",
    ):
        raise ValueError("Expected completed pinned native workflow")
    jobs = json.loads(fetch(path + "/jobs?per_page=100"))["jobs"]
    if len({j["name"] for j in jobs}) != 24 or len(jobs) != 24:
        raise ValueError("Expected all 24 jobs")
    decisions = {}
    try:
        with zipfile.ZipFile(io.BytesIO(fetch(path + "/logs"))) as logs:
            for filename in logs.namelist():
                if "/" not in filename and filename.endswith(".txt"):
                    decisions.update(
                        re.findall(
                            r"([\w-]+-\d+) cache=(hit|miss|never)\s*$",
                            logs.read(filename).decode(errors="replace"),
                            re.MULTILINE,
                        )
                    )
    except subprocess.CalledProcessError:
        print("No log access. Cache state unknown.", file=sys.stderr)
    start = info["run_started_at"]
    end = max(j["completed_at"] for j in jobs)
    rows = []
    for job in jobs:
        row = {
            k: job[k]
            for k in ("id", "name", "labels", "started_at", "completed_at", "conclusion", "steps")
        }
        row["cache"] = decisions.get(job["name"], "unknown")
        rows.append(row)
    return {
        "schema": 1,
        "backend": "native-actions",
        "source": REF,
        "run": run,
        "attempt": attempt,
        "url": info["html_url"],
        "conclusion": info["conclusion"],
        "started_at": start,
        "completed_at": end,
        "wall_s": (datetime.fromisoformat(end) - datetime.fromisoformat(start)).total_seconds(),
        "jobs": rows,
    }


if __name__ == "__main__":
    result = capture(int(sys.argv[1]), int(sys.argv[2]))
    path = Path(__file__).parent / "results" / "github"
    path.mkdir(parents=True, exist_ok=True)
    with (path / f"{result['run']}-{result['attempt']}.json").open("x") as out:
        print(json.dumps(result, indent=2), file=out)
