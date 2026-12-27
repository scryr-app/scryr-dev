# windows11-wsl2-20261227T231824Z-0f52cf01

Status · incomplete
smolvm stopped after invalid preload. See local log.

|Pair|Runtime|Mode|Outcome|Wall ms|Scheduler ms|Hits|VMs|Failed cases|
|---|---|---|---|---:|---:|---:|---:|---:|
|0|boxlite|preload|gate-failed|111330|100948|0|24|2|
|0|smolvm|preload|invalid|135790|—|—|—|—|
|1|boxlite|cold|gate-failed|78857|73223|0|24|2|
|1|boxlite|warm|gate-failed|74608|69005|7|17|2|
|2|boxlite|cold|gate-failed|78737|73295|0|24|2|
|2|boxlite|warm|gate-failed|73831|68280|7|17|2|
|3|boxlite|cold|gate-failed|79530|73916|0|24|2|
|3|boxlite|warm|gate-failed|73879|68382|7|17|2|
|4|boxlite|cold|gate-failed|76280|70704|0|24|2|
|4|boxlite|warm|gate-failed|71244|65609|7|17|2|
|5|boxlite|cold|gate-failed|78694|73163|0|24|2|
|5|boxlite|warm|gate-failed|71895|66321|7|17|2|

## Matched successful pairs

|Mode|Pairs|SmolVM median ms|BoxLite median ms|Median SmolVM / BoxLite|
|---|---:|---:|---:|---:|
|cold|0|—|—|—|
|warm|0|—|—|—|

[Laptop guide](../README.md) · [Hosted Actions reference](../../github/README.md) · [Protocol](../../../README.md)

## Windows 11 run notes

- Windows build 26300.10253, WSL 3.0.5.0, Ubuntu 24.04.5 LTS on WSL2. The guest saw 12 logical CPUs, 15,890 MiB RAM and 4 GiB swap. No explicit CPU or RAM limits were found in the Windows WSL configuration.
- AC power, Balanced plan, sleep disabled on AC. Linux home filesystem. No observed interruptions during measurement.
- Bubblewrap and KVM creation passed. Installed mise 2026.12.19 in Ubuntu and granted Docker group access for the benchmark processes only. Preserved and restored the existing Docker tags.
- Both fixture suites passed and plans matched in 6.6 seconds. Full preparation took 14 min 20 s. The default series ran for 16 min 17 s.
- SmolVM preload logged two create events on one line with a repeated scryr-job prefix. The parser reported JSONDecodeError and stopped that engine. The local log contained 24 starts and 24 deletes. No surviving guest processes were observed after the series.
- BoxLite completed preload and five cold/warm pairs. Every invocation failed api-fixable-critical and web-fixable-critical. No matched passing pairs were available for a timing comparison.
