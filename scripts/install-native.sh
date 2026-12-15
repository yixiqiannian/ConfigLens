#!/bin/sh
# Run after building from the repo root. No package install or build runs as root.
set -eu
cd "$(dirname "$0")/.."
test -s dist/index.html || { echo 'Run npm run build first'; exit 1; }
test "$(id -u)" = 0 || { echo 'Use sudo sh scripts/install-native.sh /path/to/node'; exit 1; }
node_bin=$(readlink -f "$1")
case "$node_bin" in
  /home/*|/root/*|/tmp/*) echo 'Use a system-wide Node installation outside home and tmp'; exit 1 ;;
esac
"$node_bin" -e 'if(Number(process.versions.node.split(".")[0])<22)process.exit(1)'
install -d -m 0755 /opt/configlens/dist /etc/configlens
install -m 0644 server.mjs /opt/configlens/server.mjs
install -m 0644 dist/index.html /opt/configlens/dist/index.html
ln -sfn "$node_bin" /opt/configlens/node
if [ ! -f /etc/configlens/native.env ]; then
  install -m 0600 deploy/native.env.example /etc/configlens/native.env
fi
install -m 0644 deploy/configlens.service /etc/systemd/system/configlens.service
systemctl daemon-reload
systemctl enable configlens.service
systemctl restart configlens.service
