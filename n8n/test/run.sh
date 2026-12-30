#!/bin/sh
# Runs the end-to-end tests in one version of n8n. Needs Docker on Linux, and a build of the package.
# Usage: run.sh VERSION PORT, with VICEVOX_API_KEY: a key of a workspace that has a sandbox account,
# and VICEVOX_HANDLE: the handle of that account.
# TESTS chooses the parts, action or trigger. VICEVOX_API replaces the address of the API. The trigger
# test opens a public tunnel (ssh to localhost.run) that lets only webhook deliveries through.
set -eu
cd "$(dirname "$0")/.."
version=$1 port=$2 name=vicevox-n8n-$2
folder=$(mktemp -d)
package=$folder/nodes/node_modules/n8n-nodes-vicevox
mkdir -p "$package"
cp -r dist package.json "$package/"
echo '{"name":"installed-nodes","private":true,"dependencies":{"n8n-nodes-vicevox":"*"}}' >"$folder/nodes/package.json"
[ -z "${VICEVOX_API:-}" ] || sed -i "s#https://api.vicevox.com#$VICEVOX_API#" "$package"/dist/nodes/ViceVox/api.js "$package"/dist/credentials/ViceVoxApi.credentials.js
chmod -R a+rwX "$folder"
docker rm -f "$name" >/dev/null 2>&1 || true
trap 'kill $gate $tunnel 2>/dev/null; docker rm -f "$name" >/dev/null 2>&1; rm -rf "$folder"' EXIT
node test/gate.mjs "$((port + 1))" "$port" & gate=$!
ssh -T -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile="$folder/hosts" -o ServerAliveInterval=20 \
  -R "80:127.0.0.1:$((port + 1))" nokey@localhost.run >"$folder/tunnel" 2>&1 </dev/null & tunnel=$!
public=
for _ in $(seq 40); do
  public=$(grep -oE 'https://[a-z0-9.]+\.lhr\.life' "$folder/tunnel" | head -1) && [ -n "$public" ] && break
  sleep 1
done
[ -n "$public" ] || { echo "The tunnel did not start."; tail -5 "$folder/tunnel"; exit 1; }
# The process runs as the owner of the folder.
docker run -d --label fleet=1 --network host --name "$name" -u "$(id -u):$(id -g)" -e HOME=/home/node -e N8N_PORT="$port" -e N8N_LISTEN_ADDRESS=127.0.0.1 -e WEBHOOK_URL="$public/" -e N8N_RUNNERS_BROKER_PORT="$((port + 1000))" -e N8N_DIAGNOSTICS_ENABLED=false -e N8N_VERSION_NOTIFICATIONS_ENABLED=false -e N8N_SECURE_COOKIE=false -v "$folder:/home/node/.n8n" "docker.n8n.io/n8nio/n8n:$version" >/dev/null
for _ in $(seq 90); do
  curl -s -m 2 "http://127.0.0.1:$port/healthz/readiness" | grep -q '"ok"' && curl -s -m 2 "http://127.0.0.1:$port/rest/settings" | grep -q '"data"' && break
  sleep 1
done
for part in ${TESTS:-action trigger}; do
  node "test/$part.mjs" "http://127.0.0.1:$port" || failed=1
done
[ -z "${failed:-}" ] || { docker logs "$name" 2>&1 | tail -15 | cut -c1-300; exit 1; }
