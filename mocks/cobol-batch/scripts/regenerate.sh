#!/bin/sh
# Runs the real COBOL batch (GnuCOBOL in Docker) and compares its output with the committed sample file,
# which the TypeScript codec produced (src/write-sample.ts). Needs a running Docker daemon.
set -eu
cd "$(dirname "$0")/.."

if ! docker info >/dev/null 2>&1; then
  echo "Docker is not running. Start Docker and try again; the committed data/CUSTMAST.DAT keeps working meanwhile." >&2
  exit 2
fi

docker build -t bridge-cobol-batch .
mkdir -p .out
docker run --rm -v "$PWD/.out:/out" bridge-cobol-batch

if cmp -s .out/CUSTMAST.DAT data/CUSTMAST.DAT; then
  echo "GnuCOBOL output is byte-identical to data/CUSTMAST.DAT."
else
  echo "GnuCOBOL output differs from data/CUSTMAST.DAT. Compare with: cmp -l .out/CUSTMAST.DAT data/CUSTMAST.DAT" >&2
  exit 1
fi
