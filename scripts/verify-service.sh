#!/bin/sh
set -eu
sudo sh scripts/install-native.sh "$(command -v node)"
curl --retry 6 --retry-connrefused --retry-delay 1 -fsS http://127.0.0.1:8088/healthz | grep '"status":"ok"'
sudo systemctl is-active configlens
sudo systemctl is-enabled configlens
