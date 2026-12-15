#!/bin/sh
set -eu
base="http://127.0.0.1:${PORT:-8088}"
curl -fsS "$base/healthz" | grep '"status":"ok"'
curl -fsS "$base/" -o /tmp/configlens-ui.html
grep -q 'name="configlens-api"' /tmp/configlens-ui.html
test "$(curl -sS -o /dev/null -w '%{http_code}' -X POST "$base/api")" = 403
token=$(docker compose exec -T configlens cat /tmp/configlens-token)
call_api() {
  curl -sS -H "Origin: $base" -H "Authorization: Bearer $token" \
    -H "Content-Type: application/json" -d "$1" "$base/api"
}
call_api '{"op":"options"}' | grep '"nginx"'
call_api '{"op":"nginx","text":"pid /tmp/nginx.pid; events {} http { access_log off; server { listen 8080; } }"}' | tee /dev/stderr | grep 'test is successful'
call_api '{"op":"nginx","text":"events { broken; }"}' | tee /dev/stderr | grep 'unknown directive'
if [ "${INSTALL_K8S_TOOLS:-1}" = 0 ]; then
  docker compose exec -T configlens sh -c '! command -v helm && ! command -v kubectl'
  exit 0
fi
docker compose exec -T configlens helm version --short
docker compose exec -T configlens kubectl version --client
