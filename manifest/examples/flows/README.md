# Run a cart test in BoxLite

In [index.scry](index.scry), the Forge supplies Node. `@Flow.define` turns `test_cart` into a Flow that the collector can use directly. Its parameter names the [suite](cart.test.mjs) to stage. Its return annotation names the JUnit file that the Cart block's Tests card collects.

## Write a file task

For a task that only transforms data, use `bytes` for both sides. Scryr reads the input and saves the returned bytes. Call `uppercase.task(b"hello")` to test the original function directly.

```python
from typing import Annotated

from scryr import Flow, FlowFile, Forge


@Flow.define(identifier="uppercase", forge=Forge(identifier="python"))
def uppercase(
    text: Annotated[bytes, FlowFile(path="message.txt")],
) -> Annotated[bytes, FlowFile(path="out/message.txt")]:
    return text.upper()
```

Use `Annotated[Path, FlowFile(...)]` with `pathlib.Path` for large files or tools that accept filenames. For a Path output, write the file and return its declared relative path. Return a fixed tuple of annotated files for multiple outputs. Each parameter is required, and all paths must be distinct. Add `format=ReportFormat.junit` or another report format to bind an output to a collector.

Planning reads the function source and annotations without calling the function. Use a synchronous function in a source file with only the `@Flow.define` decorator. You can also pass an undecorated function to `Flow(identifier=..., forge=..., task=...)`. Put imports inside the function. The guest receives the function and `pathlib.Path`, with no surrounding manifest globals or closures. Scryr adds Python 3.14 to the guest tools unless the Forge pins Python. Standalone mise exports can still define developer tasks. Use a Forge without tasks for Flow execution.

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

Each execution starts a fresh guest. Scryr stages the generated Python script, mise configuration and copies of the declared inputs. On success Scryr saves the original inputs and declared outputs under `.scryr/flows/run-…/` and prints the path. Set `--scryr-dir` to change the state directory. A failed task, missing file or symlink prevents publication. The CLI validates report contents during collection. The dry run executes the Flow and prints the observation locally. To publish it, push the diagram and run collection against the same Scryr server and revision without `--dry-run`.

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
