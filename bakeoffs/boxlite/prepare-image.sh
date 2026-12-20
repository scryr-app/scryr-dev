#!/usr/bin/env bash
set -euo pipefail
destination=${1:?Pass a fresh destination directory}
[[ ! -e "$destination" ]]
scratch=$(mktemp -d)
mkdir "$scratch/context"
trap 'rm -f "$scratch/image.tar"; rmdir "$scratch/context" "$scratch"' EXIT

docker buildx build --platform linux/arm64 --output "type=oci,dest=$scratch/image.tar",oci-mediatypes=true \
    --file - "$scratch/context" <<'DOCKERFILE'
FROM node:26.15.0-bookworm-slim@sha256:a0e1c1ed992a6d4cd095b532032e594cc2f8429fafc572762afcc6e30194ada0 AS node_tools
RUN npm pack @esbuild/linux-arm64@0.25.12 --pack-destination /tmp \
 && node -e 'const {hash}=require("node:crypto"); const {readFileSync}=require("node:fs"); if (hash("sha512", readFileSync(process.argv[1]), "base64") !== process.argv[2]) process.exit(1)' /tmp/esbuild-linux-arm64-0.25.12.tgz 8bwX7a8FghIgrupcxb4aUmYDLp8pX06rGh5HqDT7bB+8Rdells6mHvrFHHW2JAOPZUbnjUpKTLg6ECyzvas2AQ== \
 && tar -xzf /tmp/esbuild-linux-arm64-0.25.12.tgz -C /tmp
FROM python:3.14.6-slim-bookworm@sha256:1609c3e634a6ad5b4759f67e34c246640d41858fffde69876245fd26afd632b7
COPY --from=node_tools /usr/local/bin/node /usr/local/bin/node
COPY --from=node_tools /usr/lib/aarch64-linux-gnu/libatomic.so.1* /usr/lib/aarch64-linux-gnu/
COPY --from=node_tools /tmp/package/bin/esbuild /usr/local/bin/esbuild
RUN --network=none python --version && node --version && esbuild --version
DOCKERFILE

mkdir "$destination"
tar -xf "$scratch/image.tar" -C "$destination"
