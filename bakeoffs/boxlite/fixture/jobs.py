"""Trusted guest entry point for the four-node workload."""

import os
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

WORKSPACE = Path("/workspace")


def tests(suite: str) -> int:
    output = WORKSPACE / "output"
    result = subprocess.run(
        [
            "node",
            "--test",
            "--test-reporter=junit",
            f"--test-reporter-destination={output}",
            str(WORKSPACE / f"{suite}.test.mjs"),
        ],
        env={**os.environ, "SERVICE_MODULE": str(WORKSPACE / "server.mjs")},
        check=False,
    )
    report = ET.parse(output)
    root = report.getroot()
    if root.tag == "testsuite":
        suite_root = root
        root = ET.Element("testsuites")
        root.append(suite_root)
    suites = root.findall("testsuite")
    direct_cases = root.findall("testcase")
    if direct_cases:
        grouped = ET.SubElement(root, "testsuite")
        for case in direct_cases:
            root.remove(case)
            grouped.append(case)
        suites.append(grouped)
    if not suites:
        raise ValueError("Expected at least one JUnit suite")
    for index, element in enumerate(suites, 1):
        element.set("name", f"{suite}-{index}")
    ET.ElementTree(root).write(output, encoding="utf-8", xml_declaration=True)
    failed = root.find(".//failure") is not None or root.find(".//error") is not None
    if result.returncode not in (0, 1) or failed != (result.returncode == 1):
        raise ValueError(f"Inconsistent test result: {result.returncode}")
    return 23 if failed else 0


def merge() -> int:
    root = ET.Element("testsuites")
    for suite in ("api", "health"):
        report = ET.parse(WORKSPACE / f"{suite}.xml")
        root.extend(report.getroot().findall("testsuite"))
    ET.ElementTree(root).write(WORKSPACE / "output", encoding="utf-8", xml_declaration=True)
    failed = root.find(".//failure") is not None or root.find(".//error") is not None
    return 23 if failed else 0


def main(job: str) -> int:
    if job == "build":
        subprocess.run(
            [
                "esbuild",
                "server.ts",
                "--bundle",
                "--platform=node",
                "--format=esm",
                "--outfile=output",
            ],
            cwd=WORKSPACE,
            check=True,
        )
        return 0
    if job == "merge":
        return merge()
    if job in {"api", "health"}:
        return tests(job)
    raise ValueError(f"Unknown job {job!r}")


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
