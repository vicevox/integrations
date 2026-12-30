#!/bin/sh
# Installs the package in one version of Activepieces and runs flows against the ViceVox Sandbox. Needs
# Docker, and `npm run build` first.
# Usage: run.sh VERSION [PORT], with VICEVOX_API_KEY: a key that is not limited to workspaces, and
# VICEVOX_WORKSPACE and VICEVOX_HANDLE: a sandbox account. VICEVOX_API replaces the address of the API.
# The trigger test opens a public tunnel (ssh to localhost.run) that lets only webhook deliveries through.
set -eu
cd "$(dirname "$0")/.."
version=$1 port=${2:-8093} name=vicevox-activepieces-${2:-8093}
folder=$(mktemp -d)
. ../tools/tunnel.sh
trap 'close_tunnel; docker rm -fv "$name" >/dev/null 2>&1; rm -rf "$folder"' EXIT
docker rm -fv "$name" >/dev/null 2>&1 || true
open_tunnel "$port" /api/v1/webhooks/ "$folder"
docker run -d --label fleet=1 --network host --name "$name" -e AP_PORT="$port" \
  -e AP_DB_TYPE=PGLITE -e AP_REDIS_TYPE=MEMORY -e AP_EXECUTION_MODE=UNSANDBOXED -e AP_TELEMETRY_ENABLED=false \
  -e AP_FRONTEND_URL="$public" -e AP_ENCRYPTION_KEY="$(openssl rand -hex 16)" -e AP_JWT_SECRET="$(openssl rand -hex 32)" \
  "ghcr.io/activepieces/activepieces:$version" >/dev/null

# The package that npm gets.
npm pack --ignore-scripts --silent --pack-destination "$folder" >/dev/null
tar -xzf "$folder"/*.tgz -C "$folder"
[ -z "${VICEVOX_API:-}" ] || perl -pi -e "s#https://api.vicevox.com#$VICEVOX_API#g" "$folder/package/dist/index.js"
tar -czf "$folder/piece.tgz" -C "$folder" package

for _ in $(seq 150); do
  curl -sf -m 5 "http://127.0.0.1:$port/api/v1/flags" | grep -q '{' && break
  [ "$(docker inspect -f '{{.State.Running}}' "$name")" = true ] || break
  sleep 1
done
node test/e2e.mjs "http://127.0.0.1:$port" "$folder/piece.tgz" || { docker logs "$name" 2>&1 | grep -v '"level":"info"' | tail -30 | cut -c1-600; exit 1; }
