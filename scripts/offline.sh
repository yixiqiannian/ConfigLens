#!/bin/sh
# Run from the extracted bundle. The working directory is the Compose project.
set -eu
cd "$(dirname "$0")"
case "$(uname -m)" in
  x86_64|amd64) ;;
  *) echo '此离线包仅支持 Linux x86_64 / amd64。' >&2; exit 1 ;;
esac
docker compose version
sha256sum -c SHA256SUMS
docker compose -f compose.offline.yaml config --quiet
docker load -i configlens-images.tar.gz
docker compose -f compose.offline.yaml up -d --no-build --pull never --wait --wait-timeout 90
docker compose -f compose.offline.yaml ps
