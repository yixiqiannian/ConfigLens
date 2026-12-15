#!/bin/sh
# Package exactly the two already-tested Docker images, without runtime settings.
set -eu
dir=dist/offline
mkdir -p "$dir"
sed '/^    build:$/,/^    image:/ { /^    image:/!d; }' compose.yaml > "$dir/compose.offline.yaml"
docker compose -f "$dir/compose.offline.yaml" config --quiet
if grep -q '^    build:' "$dir/compose.offline.yaml"; then exit 1; fi
images=$(docker compose -f "$dir/compose.offline.yaml" config --images)
test "$(echo "$images" | wc -l)" -eq 2
for image in $images; do
  test "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image")" = linux/amd64
done
docker save -o "$dir/configlens-images.tar" $images
gzip -1f "$dir/configlens-images.tar"
cp scripts/offline.sh "$dir/"
(cd "$dir" && sha256sum configlens-images.tar.gz compose.offline.yaml > SHA256SUMS)
