# SmolVM Rust SDK worker

Use the 1.42.0 release assets for the host architecture. Extract the lib
directory, agent-rootfs and disk templates together. No SmolVM CLI is needed.
Run `bash trials/smolvm/sdk/build.sh /absolute/path/to/assets` and set
`SCRYR_SMOLVM_WORKER` to the resulting absolute scryr-smol-worker path.
Build Scryr with Rust 1.100.1 in release mode. Use a short private
`SCRYR_SMOLVM_STATE` directory and a local OCI archive with matching
`SCRYR_SMOLVM_IMAGE` and `SCRYR_SMOLVM_SHA256`.

The supervisor verifies and stages the image once per collection. Each cache
miss gets one SDK process with a deadline, two vCPUs, 2 GiB, offline mounts
and a parent-watched VMM. Cache hits bypass the worker. The worker uses the
upstream Rust lockfile separately because BoxLite and SmolVM link different
SQLite versions. The SDK calls back into this executable for its VMM boot.

Upstream 1.42.0 uses CLI subprocesses even for embedded disk seeding.
seed.patch builds the local archive seed via EmbeddedRuntime, suppressing
the builder's image entrypoint while the agent flattens the archive.
It retains the engine's lock, staging, publication and disk cloning.
Registry images are rejected. This is a patched engine benchmark.
