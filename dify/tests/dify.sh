#!/bin/sh
# Starts a small Dify Community Edition, installs the plugin in it and runs a workflow with its tools.
# Needs Docker on Linux. It uses the ports 25001 to 25004.
# Usage: dify.sh DIFY_CLI DIFY_VERSION PLUGIN_DAEMON_VERSION, with VICEVOX_API_KEY and VICEVOX_HANDLE of a sandbox
# account. VICEVOX_API replaces the address of the API.
set -eu
cli=$(realpath "$1") version=$2 daemon=$3
cd "$(dirname "$0")"
work=$(mktemp -d)
clean() {
  docker rm -f -v vv-dify-api vv-dify-worker vv-dify-plugins vv-dify-db vv-dify-redis >/dev/null 2>&1 || true
  docker volume rm -f vv-dify-storage >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap clean EXIT
cp -R .. "$work/vicevox"
rm -rf "$work/vicevox/build"
[ -z "${VICEVOX_API:-}" ] || sed -i "s|^API_URL = .*|API_URL = \"$VICEVOX_API\"|" "$work/vicevox/vicevox_api/client.py"
"$cli" plugin package "$work/vicevox" -o "$work/vicevox.difypkg"

run() { name=$1; shift; docker run -d --label fleet=1 --network host --name "vv-dify-$name" "$@" >/dev/null; }
run db --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD=test -e POSTGRES_DB=dify postgres:16 -c port=25003 -c listen_addresses=127.0.0.1
run redis redis:8-alpine redis-server --port 25004 --bind 127.0.0.1 --requirepass test
until docker exec vv-dify-db pg_isready -q -p 25003 -h 127.0.0.1; do sleep 1; done
docker exec vv-dify-db createdb -U postgres -p 25003 -h /var/run/postgresql dify_plugin

common="-e DB_TYPE=postgresql -e DB_HOST=127.0.0.1 -e DB_PORT=25003 -e DB_USERNAME=postgres -e DB_PASSWORD=test
  -e REDIS_HOST=127.0.0.1 -e REDIS_PORT=25004 -e REDIS_PASSWORD=test"
api="$common -e DB_DATABASE=dify -e SECRET_KEY=test -e DIFY_PORT=25001 -e DIFY_BIND_ADDRESS=127.0.0.1
  -e CELERY_BROKER_URL=redis://:test@127.0.0.1:25004/1 -e PLUGIN_DAEMON_URL=http://127.0.0.1:25002
  -e PLUGIN_DAEMON_KEY=server-key -e INNER_API_KEY_FOR_PLUGIN=inner-key -e CHECK_UPDATE_URL= -e MARKETPLACE_ENABLED=false
  -e STORAGE_TYPE=opendal -e OPENDAL_SCHEME=fs -e OPENDAL_FS_ROOT=/storage -v vv-dify-storage:/storage"
# The API saves the key of the credentials there, and the worker reads it.
docker run --rm -u 0 --entrypoint chmod -v vv-dify-storage:/storage "langgenius/dify-api:$version" 777 /storage
run api $api -e MODE=api -e MIGRATION_ENABLED=true "langgenius/dify-api:$version"
run plugins $common -e DB_DATABASE=dify_plugin -e SERVER_PORT=25002 -e SERVER_KEY=server-key \
  -e DIFY_INNER_API_URL=http://127.0.0.1:25001 -e DIFY_INNER_API_KEY=inner-key -e FORCE_VERIFYING_SIGNATURE=false \
  -e PLUGIN_REMOTE_INSTALLING_ENABLED=false -e PLUGIN_STORAGE_TYPE=local -e PLUGIN_STORAGE_LOCAL_ROOT=/app/storage \
  -e PLUGIN_WORKING_PATH=/app/storage/cwd "langgenius/dify-plugin-daemon:$daemon-local"
for _ in $(seq 150); do curl -sf -m 2 http://127.0.0.1:25001/health >/dev/null && break; sleep 2; done
run worker $api -e MODE=worker -e MIGRATION_ENABLED=false "langgenius/dify-api:$version"

python3 dify.py http://127.0.0.1:25001 "$work/vicevox.difypkg" || {
  for name in api worker plugins; do echo "== $name"; docker logs --tail 40 "vv-dify-$name" 2>&1; done
  exit 1
}
echo "ok: Dify $version"
