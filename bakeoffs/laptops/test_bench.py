"""Exercise scoring with synthetic events and the saved hosted reference."""

import json
import tempfile
import unittest
from pathlib import Path

from bench import RESULTS, save, validate


class TrialTests(unittest.TestCase):
    def setUp(self) -> None:
        self.plan = {
            "nodes": [{"id": str(i), "cache": "auto" if i < 7 else "never"} for i in range(24)]
        }
        self.report: dict = {
            "scope": "northwind-ci",
            "data": {"cases": [{"suite": "web", "name": "loads", "status": "passed"}]},
        }
        self.row: dict = {
            "backend": "boxlite",
            "pair": 1,
            "mode": "warm",
            "exit": 0,
            "wall_ms": 30,
            "events": [{"phase": "inventory", "boxes": 0}],
        }
        for i in range(24):
            self.row["events"].append(
                {"phase": "job", "id": str(i), "cache": "hit" if i < 7 else "miss", "end_ms": i}
            )
            if i >= 7:
                for phase in ("start", "delete"):
                    self.row["events"].append({"phase": phase, "machine": i, "status": 0})

    def test_scoring(self) -> None:
        validate(self.row, self.plan, self.report)
        self.assertEqual(self.row["guests"], 17)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            meta = {"issues": [], "status": "complete", "repeats": 1}
            other = {**self.row, "backend": "smolvm", "wall_ms": 60}
            save(path, meta, [self.row, other])
            self.assertIn("|warm|1|60|30|2.000|", (path / "README.md").read_text())
            other["cases"] = []
            save(path, meta, [self.row, other])
            self.assertIn("|warm|0|", (path / "README.md").read_text())

    def test_gate_failure(self) -> None:
        self.report["data"]["cases"][0]["status"] = "failed"
        self.row["exit"] = 1
        validate(self.row, self.plan, self.report)
        self.assertEqual(self.row["status"], "gate-failed")

    def test_leak(self) -> None:
        self.row["events"].pop()
        with self.assertRaisesRegex(ValueError, "lifecycle"):
            validate(self.row, self.plan, self.report)

    def test_wrong_cache(self) -> None:
        self.row["mode"] = "cold"
        with self.assertRaisesRegex(ValueError, "cache"):
            validate(self.row, self.plan, self.report)

    def test_hosted_vm_evidence(self) -> None:
        native = json.loads((RESULTS / "github/50688541708-2.json").read_text())
        plan = {
            "nodes": [
                {"id": job["name"], "cache": "auto" if job["cache"] == "hit" else "never"}
                for job in native["jobs"]
            ]
        }
        reference = None
        for path in (RESULTS / "github").glob("*.jsonl"):
            for line in path.read_text().splitlines():
                row = json.loads(line)
                cases = [
                    dict(zip(("suite", "name", "status"), case, strict=True))
                    for case in row["cases"]
                ]
                row["exit"] = 1
                validate(row, plan, {"scope": "northwind-ci", "data": {"cases": cases}})
                self.assertEqual(row["failed"], 2)
                if reference is None:
                    reference = row["cases"]
                self.assertEqual(reference, row["cases"])
        self.assertIsNotNone(reference)

    def test_hosted_pair(self) -> None:
        for attempt, decision in [(1, "miss"), (2, "hit")]:
            data = json.loads((RESULTS / "github" / f"50688541708-{attempt}.json").read_text())
            self.assertEqual(len(data["jobs"]), 24)
            self.assertEqual(sum(j["cache"] == decision for j in data["jobs"]), 7)


if __name__ == "__main__":
    unittest.main()
