# macos-20261227T231005Z-875f7117

Status · incomplete
smolvm stopped after invalid warm. See local log.
boxlite stopped after invalid warm. See local log.

|Pair|Runtime|Mode|Outcome|Wall ms|Scheduler ms|Hits|VMs|Failed cases|
|---|---|---|---|---:|---:|---:|---:|---:|
|0|boxlite|preload|gate-failed|78971|71226|0|24|2|
|0|smolvm|preload|gate-failed|57353|50841|0|24|2|
|1|smolvm|cold|gate-failed|41675|38368|0|24|2|
|1|smolvm|warm|invalid|38707|—|—|—|—|
|1|boxlite|cold|gate-failed|40281|37426|0|24|2|
|1|boxlite|warm|invalid|34158|—|—|—|—|

## Run notes

- AC power, Low Power Mode off, and sleep inhibited during preparation and measurement. No manual interruptions during measurement.
- Preparation took 2m 15s on the first attempt and 4m 45s on the successful retry, excluding prerequisite installation and Colima startup. Docker Desktop failed during its privileged helper repair. A dedicated ARM64 Colima Docker context with the containerd image store built the shared OCI archive. The Colima VM was stopped before measurement.
- Both preloads and the first cold pair validated their job counts, cache misses and VM lifecycle. All four reports contained the same 107 case outcomes. The release gate failed on `web-fixable-critical` and `api-fixable-critical`.
- Both warm attempts observed seven cache hits. SmolVM workers interleaved two start events on stderr, causing the JSON parser to reject the run. BoxLite's parser counted 17 starts and 16 deletes. The raw stderr shows the missing successful delete prefixed by a progress dot, and the final inventory was empty. The harness stopped both engines after their first invalid warm attempt. The series has zero matched passing pairs.

## Matched successful pairs

|Mode|Pairs|SmolVM median ms|BoxLite median ms|Median SmolVM / BoxLite|
|---|---:|---:|---:|---:|
|cold|0|—|—|—|
|warm|0|—|—|—|

[Laptop guide](../README.md) · [Hosted Actions reference](../../github/README.md) · [Protocol](../../../README.md)
