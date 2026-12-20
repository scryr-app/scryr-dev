"""Resolve the trusted ARM64 toolchain once. Only the SDK and worker enter the image."""

import hashlib
import json
import shutil
import subprocess
import tarfile
import tempfile
import tomllib
from pathlib import Path

BASE = "python@sha256:4c92ffcde4dd6f1ff72a24518f49fd4990b27134987dfa31a733badde66df9f8"
MISE = "mise-v2026.12.7-linux-arm64.tar.gz"
CHECKSUM = "98442d0a565fbd25a8e1393e9a830c8f118215210713065668109bada9e507a4"
FIXTURE = Path("manifest/tests/samples/web-ci")
WORKER = Path("trials/smolvm/guest.py")


def sha(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def resolve(out: Path) -> None:
    cli = Path("crystal/target/debug/scryr")
    config = subprocess.check_output(
        [
            cli,
            "export",
            "mise",
            "--forge",
            "web-ci",
            "--manifest-dir",
            FIXTURE.resolve(),
            "--scryr-dir",
            Path(".cache/scryr").resolve(),
        ],
        text=True,
    )
    tools = tomllib.loads(config)["tools"]
    if tools != {"python": "3.14.6", "node": "26.15.0", "npm:esbuild": "0.25.12"}:
        raise ValueError("Tool pins differ from the reviewed ARM64 image")
    lock = tomllib.loads(Path("manifest/uv.lock").read_text())
    versions = {p["name"]: p["version"] for p in lock["package"]}
    deps = " ".join(
        f"{name}=={versions[name]}"
        for name in (
            "pydantic",
            "annotated-types",
            "pydantic-core",
            "typing-extensions",
            "typing-inspection",
        )
    )
    node = tools["node"]
    esbuild = tools["npm:esbuild"]
    out.mkdir(parents=True, exist_ok=True)
    (out / "web-ci.toml").write_text(config)
    with tempfile.TemporaryDirectory() as directory:
        stage = Path(directory)
        archive = out / MISE
        if not archive.exists():
            subprocess.run(
                [
                    "gh",
                    "release",
                    "download",
                    "v2026.12.7",
                    "-R",
                    "jdx/mise",
                    "-p",
                    MISE,
                    "-D",
                    out,
                ],
                check=True,
            )
        if sha(archive) != CHECKSUM:
            raise ValueError("mise checksum mismatch")
        with tarfile.open(archive) as tar:
            tar.extract("mise/bin/mise", stage, filter="data")
        shutil.copytree(
            "manifest/scryr/src/scryr",
            stage / "scryr",
            ignore=shutil.ignore_patterns("__pycache__", "*.pyc"),
        )
        shutil.copyfile(WORKER, stage / "guest.py")
        (stage / "Dockerfile").write_text(f"""FROM {BASE}
COPY mise/bin/mise /usr/local/bin/mise
ENV MISE_DATA_DIR=/opt/mise MISE_YES=1
RUN apt-get update && apt-get install -y --no-install-recommends libatomic1 && rm -rf /var/lib/apt/lists/*
RUN mise install node@{node} && /opt/mise/installs/node/{node}/bin/node -v
ENV PATH="/opt/mise/installs/node/{node}/bin:${{PATH}}"
RUN mise install npm:esbuild@{esbuild} && find /opt/mise -name esbuild -ls && cp "$(find /opt/mise -name esbuild -type f -size +1M | head -1)" /usr/local/bin/esbuild && esbuild --version
RUN pip install --no-cache-dir {deps}
COPY scryr /usr/local/lib/python3.14/site-packages/scryr
COPY guest.py /opt/worker.py
RUN python -I -c "import scryr.jobs.plan" && node -v && esbuild --version
""")
        tag = "scryr-smolvm:228"
        subprocess.run(
            ["docker", "build", "--platform", "linux/arm64", "-t", tag, stage],
            check=True,
        )
        image_id = subprocess.check_output(
            ["docker", "image", "inspect", tag, "--format", "{{.Id}}"], text=True
        ).strip()
        image = out / "jobs.tar"
        subprocess.run(["docker", "save", tag, "-o", image], check=True)
        (out / "resolution.json").write_text(
            json.dumps(
                {
                    "platform": "linux/arm64",
                    "base": BASE,
                    "tools": tools,
                    "mise_sha256": CHECKSUM,
                    "dependencies": deps,
                    "worker_sha256": sha(WORKER),
                    "image": image_id,
                    "archive_sha256": sha(image),
                },
                indent=2,
            )
            + "\n"
        )


if __name__ == "__main__":
    resolve(Path(".cache/resolved"))
