# linux-20261227T231504Z-2da7748d

Status · incomplete
smolvm stopped after invalid cold. See local log.

|Pair|Runtime|Mode|Outcome|Wall ms|Scheduler ms|Hits|VMs|Failed cases|
|---|---|---|---|---:|---:|---:|---:|---:|
|0|boxlite|preload|gate-failed|76298|68487|0|24|2|
|0|smolvm|preload|gate-failed|89109|76572|0|24|2|
|1|smolvm|cold|gate-failed|63598|56431|0|24|2|
|1|smolvm|warm|gate-failed|59423|52321|7|17|2|
|1|boxlite|cold|gate-failed|57780|53144|0|24|2|
|1|boxlite|warm|gate-failed|54321|49615|7|17|2|
|2|boxlite|cold|gate-failed|56527|51746|0|24|2|
|2|boxlite|warm|gate-failed|53421|48709|7|17|2|
|2|smolvm|cold|gate-failed|63564|56528|0|24|2|
|2|smolvm|warm|gate-failed|58299|51187|7|17|2|
|3|smolvm|cold|invalid|64203|—|—|—|—|
|3|boxlite|cold|gate-failed|56537|51783|0|24|2|
|3|boxlite|warm|gate-failed|53404|48702|7|17|2|
|4|boxlite|cold|gate-failed|55952|51074|0|24|2|
|4|boxlite|warm|gate-failed|55716|51022|7|17|2|
|5|boxlite|cold|gate-failed|58397|53580|0|24|2|
|5|boxlite|warm|gate-failed|53068|48307|7|17|2|

## Matched successful pairs

|Mode|Pairs|SmolVM median ms|BoxLite median ms|Median SmolVM / BoxLite|
|---|---:|---:|---:|---:|
|cold|0|—|—|—|
|warm|0|—|—|—|

[Laptop guide](../README.md) · [Hosted Actions reference](../../github/README.md) · [Protocol](../../../README.md)

## Trial notes

Incomplete first series on the Ubuntu Alienware Aurora R5 desktop, performance profile, AC power. Initial setup took about 13 minutes 25 seconds including package installation, Rust builds and Docker preparation. The shared archive was exported into a user-owned file after a Docker permissions error.

SmolVM cold pair 3 emitted two consecutive scryr-job prefixes followed by two adjacent JSON objects on one line. The original parser stopped decoding at that line. The two objects were start events for browser_tests-1 and build_storefront-1. Offline decoding confirmed 24 starts, matching deletions and the two failing vulnerability checks. The original invalid record remains in raw.jsonl and is excluded from comparison. BoxLite finished its five pairs. Use the separate repeat for paired analysis.
