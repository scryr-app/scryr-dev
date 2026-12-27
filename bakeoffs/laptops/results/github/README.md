# Hosted reference · Northwind on Ubuntu 24.04

These are historical observations. Every attempt failed the release gate. None qualifies as a successful release. The two timing boundaries differ.

| Native Actions attempt | Observed result cache | Workflow start to last job finish | Result |
|---|---|---:|---|
| [1](50688541708-1.json) | 7 misses | 269 s | Only release_gate-1 failed |
| [2](50688541708-2.json) | 7 hits | 216 s | Only release_gate-1 failed |

[Workflow run](https://github.com/scryr-app/ex-northwind-commerce/actions/runs/50688541708) · Each JSON file keeps GitHub job and step timestamps, conclusions, runner labels and cache decisions extracted from job logs. Timing includes orchestration and artifact transfers after the attempt starts. The 17 always-run jobs have cache state `never`. There is no verified case-level match with the VM attempts.

| Scryr wrapper on hosted runner | Preload | Cold | Warm |
|---|---:|---:|---:|
| [SmolVM](smolvm-50688845512.jsonl) | 113.359 s | 72.508 s | 69.241 s |
| [BoxLite](boxlite-50688844666.jsonl) | 111.869 s | 60.540 s | 54.644 s |

[SmolVM run](https://github.com/scryr-app/ex-northwind-commerce/actions/runs/50688845512) and [BoxLite run](https://github.com/scryr-app/ex-northwind-commerce/actions/runs/50688844666) used Scryr `5409535`. Each JSONL row retains the artifact ID, wrapper and scheduler measurements from summary.json, every structured scryr-job event from stderr and the case triples from the collector report. All six reports had 107 cases including failures for web-fixable-critical and api-fixable-critical. Cold started 24 guests and warm started 17 with seven hits.

The VM timer excludes workflow setup, compilation, image preparation and database download. These were separate hosted machines with independently built images. The archives do not establish equal image and database digests. One failed run per condition cannot establish a winner. Keep these records separate from laptop pairs.
