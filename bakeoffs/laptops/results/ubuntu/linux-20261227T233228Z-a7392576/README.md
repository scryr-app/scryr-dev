# linux-20261227T233228Z-a7392576

Status · complete

|Pair|Runtime|Mode|Outcome|Wall ms|Scheduler ms|Hits|VMs|Failed cases|
|---|---|---|---|---:|---:|---:|---:|---:|
|0|boxlite|preload|gate-failed|74442|69457|0|24|2|
|0|smolvm|preload|gate-failed|82713|73076|0|24|2|
|1|smolvm|cold|gate-failed|64303|57244|0|24|2|
|1|smolvm|warm|gate-failed|61539|54438|7|17|2|
|1|boxlite|cold|gate-failed|57988|53281|0|24|2|
|1|boxlite|warm|gate-failed|55172|50494|7|17|2|
|2|boxlite|cold|gate-failed|56104|51369|0|24|2|
|2|boxlite|warm|gate-failed|55060|50390|7|17|2|
|2|smolvm|cold|gate-failed|63652|56507|0|24|2|
|2|smolvm|warm|gate-failed|59518|52423|7|17|2|
|3|smolvm|cold|gate-failed|61671|54605|0|24|2|
|3|smolvm|warm|gate-failed|58200|51050|7|17|2|
|3|boxlite|cold|gate-failed|56693|52019|0|24|2|
|3|boxlite|warm|gate-failed|53024|48271|7|17|2|
|4|boxlite|cold|gate-failed|57672|52991|0|24|2|
|4|boxlite|warm|gate-failed|53145|48430|7|17|2|
|4|smolvm|cold|gate-failed|62931|55829|0|24|2|
|4|smolvm|warm|gate-failed|61455|54403|7|17|2|
|5|smolvm|cold|gate-failed|65321|58209|0|24|2|
|5|smolvm|warm|gate-failed|58278|51080|7|17|2|
|5|boxlite|cold|gate-failed|55993|51308|0|24|2|
|5|boxlite|warm|gate-failed|55379|50667|7|17|2|

## Matched successful pairs

|Mode|Pairs|SmolVM median ms|BoxLite median ms|Median SmolVM / BoxLite|
|---|---:|---:|---:|---:|
|cold|0|—|—|—|
|warm|0|—|—|—|

[Laptop guide](../README.md) · [Hosted Actions reference](../../github/README.md) · [Protocol](../../../README.md)

## Matched runs with failed release gates

All 22 invocations produced the same 107 case outcomes. The web-fixable-critical and api-fixable-critical checks failed each time. The table below describes elapsed time to that result. No run qualified as a successful release.

| Result cache | Pairs | SmolVM median | BoxLite median | BoxLite reduction vs SmolVM median |
|---|---:|---:|---:|---:|
| cold | 5 | 63.652 s | 56.693 s | 10.9% |
| warm | 5 | 59.518 s | 55.060 s | 7.5% |

BoxLite finished sooner in all ten measured pairs. Both preload runs are excluded from the medians. All 458 guest starts had matching deletions. Every warm invocation reused seven jobs. Results apply to this host and workload only.

## Setup and repeat

Ubuntu 26.04.1 on an Alienware Aurora R5 desktop, AC power, performance profile, sleep inhibited. Initial preparation took about 13 minutes 25 seconds including Docker and compiler installation, release builds and image preparation. Docker exported the archive into a user-owned file. The runtimes ran as the regular user.

This is a fresh repeat after the [incomplete series](../linux-20261227T231504Z-2da7748d/README.md). The only runner change was local parsing of concurrent stderr events after timing. For repeated scryr-job prefixes on a line, the decoder consumes one JSON object per prefix and rejects extra data. The task order, cache policy, validation, release binaries, image and Trivy database stayed the same. The repeat used fresh VM stores and result caches. The recorded revision identifies the source checkout before the local parser adjustment.
