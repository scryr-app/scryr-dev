# Run a cart test in BoxLite

The complete [index.scry](index.scry) uses the same Forge for local mise export and guest execution. The Flow names a Forge task, lists the [test file](cart.test.mjs) it can read, and declares the JUnit file to save. The collector binds that file to the Cart block's Tests card.

## Run the example

From the repository root, use the project's mise toolchain with `protoc` on PATH and a BoxLite-capable host. The first build downloads the native BoxLite runtime. The first run pulls a Debian mise image and installs the declared tools inside the guest. Set `image` on `Forge` to select a Linux OCI image with mise, `/bin/sh` and `/usr/bin/sleep`. The image must support the host architecture. The guest runs mise from `/usr/local/bin`, `/usr/bin` or `/bin`.

`scryr flow --plan` shows the effective image or layout. A local OCI directory in `SCRYR_BOXLITE_LAYOUT` takes priority, followed by `SCRYR_BOXLITE_IMAGE`, then the Forge’s `image`. Omitting all three uses `ghcr.io/jdx/mise:2026.10.4-debian`.

```sh
mise run contribute:build:flows
scryr=crystal/target/debug/scryr
example=manifest/examples/flows
"$scryr" check --manifest-dir "$example"
"$scryr" export mise --manifest-dir "$example" --forge node
"$scryr" flow cart-tests --manifest-dir "$example" --plan
"$scryr" flow cart-tests --manifest-dir "$example"
"$scryr" collect cart-junit --manifest-dir "$example" --dry-run
```

Each execution starts a fresh guest. Only the generated mise configuration and copies of the declared inputs enter the workspace. On success Scryr saves the original inputs and declared outputs under `.scryr/flows/run-…/` and prints the path. Set `--scryr-dir` to change the state directory. A failed task, missing file or symlink prevents publication. The CLI validates report contents during collection. The dry run executes the Flow and prints the observation locally. To publish it, push the diagram and run collection against the same Scryr server and revision without `--dry-run`.

All Flows using the same Forge share its image. Scryr omits this guest setting from exported `mise.toml`. The optional `image` argument on `Collector.node_tests` configures its built-in Forge.

## Use the predefined collector

This shorter complete entrypoint packages the same tool, task and JUnit binding. The preset also retains failed test results when Node emits a report.

```python
from scryr import Collector, Diagram, Manifest

cart = Manifest(
    identifier="cart",
    title="Cart",
    collectors=[Collector.node_tests(identifier="cart-tests", suite="cart.test.mjs")],
)
shop = Diagram(title="Shop", manifests=[cart])
```

Run this variant with `scryr collect cart-tests --dry-run`. A custom collector can pair a Flow with JUnit, health, Trivy, SARIF, CycloneDX, SPDX or settings evidence. Its report path and provider must match a declared output. Use `FlowFile(path="dist/app.js")` for a file with no report integration.
