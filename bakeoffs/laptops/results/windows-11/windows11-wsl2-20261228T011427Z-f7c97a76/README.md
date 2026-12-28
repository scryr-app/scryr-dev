# windows11-wsl2-20261228T011427Z-f7c97a76

Status · complete

|Pair|Runtime|Mode|Outcome|Wall ms|Scheduler ms|Hits|VMs|Failed cases|
|---|---|---|---|---:|---:|---:|---:|---:|
|0|boxlite|preload|gate-failed|109991|103217|0|24|2|
|0|smolvm|preload|gate-failed|125514|113601|0|24|2|
|1|smolvm|cold|gate-failed|92247|84068|0|24|2|
|1|smolvm|warm|gate-failed|85847|77941|7|17|2|
|1|boxlite|cold|gate-failed|76723|71322|0|24|2|
|1|boxlite|warm|gate-failed|75263|69869|7|17|2|
|2|boxlite|cold|gate-failed|77066|71606|0|24|2|
|2|boxlite|warm|gate-failed|72587|66991|7|17|2|
|2|smolvm|cold|gate-failed|94971|86772|0|24|2|
|2|smolvm|warm|gate-failed|87420|79313|7|17|2|
|3|smolvm|cold|gate-failed|95426|87267|0|24|2|
|3|smolvm|warm|gate-failed|85874|77694|7|17|2|
|3|boxlite|cold|gate-failed|76627|71044|0|24|2|
|3|boxlite|warm|gate-failed|73552|67996|7|17|2|
|4|boxlite|cold|gate-failed|76899|71442|0|24|2|
|4|boxlite|warm|gate-failed|71914|66529|7|17|2|
|4|smolvm|cold|gate-failed|92511|84506|0|24|2|
|4|smolvm|warm|gate-failed|86809|78832|7|17|2|
|5|smolvm|cold|gate-failed|97109|88048|0|24|2|
|5|smolvm|warm|gate-failed|86683|78683|7|17|2|
|5|boxlite|cold|gate-failed|79316|73871|0|24|2|
|5|boxlite|warm|gate-failed|72960|67356|7|17|2|

## Matched successful pairs

|Mode|Pairs|SmolVM median ms|BoxLite median ms|Median SmolVM / BoxLite|
|---|---:|---:|---:|---:|
|cold|0|—|—|—|
|warm|0|—|—|—|

[Laptop guide](../README.md) · [Hosted Actions reference](../../github/README.md) · [Protocol](../../../README.md)

## Windows 11 rerun

This repeats the [incomplete series](../windows11-wsl2-20261227T231824Z-0f52cf01/README.md) on Windows build 26300.10253, WSL 3.0.5.0 and Ubuntu 24.04.5 LTS. The guest had 12 logical CPUs, 15,890 MiB RAM and 4 GiB swap with no explicit Windows WSL CPU or RAM limits. AC power, Balanced plan, sleep disabled on AC. No observed measurement interruptions.

The recorded revision is a local commit based on 022d024. In trials/smolvm/sdk/worker.rs the time function formats each scryr-job prefix, JSON event and newline into one string and writes it with stderr().lock().write_all(). The worker rebuild took 6 min 5 s. The original preparation took 14 min 20 s. The CLI, plan, image, offline scanner database and parser stayed unchanged. KVM and bubblewrap passed. The repeat used fresh VM stores and result caches and took 30 min 46 s.

All 22 invocations produced valid scheduler records and identical outcomes for 107 cases. All 458 guest starts matched successful deletes. Every cold run had zero hits and every warm run had seven. The api-fixable-critical and web-fixable-critical checks failed each time, giving exit code 1.

## Time to failed release gate

Medians exclude preload and describe only this host and workload. No pair passed the release gate.

| Cache | Pairs | SmolVM median | BoxLite median |
|---|---:|---:|---:|
| Cold | 5 | 94.971 s | 76.899 s |
| Warm | 5 | 86.683 s | 72.960 s |
