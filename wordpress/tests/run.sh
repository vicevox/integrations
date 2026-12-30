#!/bin/sh
# Tests the plugin in a real WordPress against the ViceVox Sandbox, and runs Plugin Check. Needs Docker on Linux.
# Usage: run.sh WORDPRESS_VERSION [DB_PORT], with VICEVOX_API_KEY and VICEVOX_HANDLE of a sandbox account.
# VICEVOX_API replaces the address of the API.
set -eu
cd "$(dirname "$0")/.."
version=$1 port=${2:-33069} name=vicevox-wp-$$
site=$(mktemp -d)
trap 'docker rm -fv "$name" >/dev/null 2>&1; rm -rf "$site"' EXIT
docker run -d --label fleet=1 --network host --name "$name" -e MARIADB_ROOT_PASSWORD=test -e MARIADB_DATABASE=wordpress \
  mariadb:11 --port="$port" --bind-address=127.0.0.1 >/dev/null
# The process runs as the owner of the folder.
wp() {
  docker run --rm -i --network host -v "$site:/var/www/html" -u "$(id -u):$(id -g)" -e HOME=/tmp -e VICEVOX_API_KEY -e VICEVOX_HANDLE \
    -e VICEVOX_API --entrypoint php wordpress:cli -d memory_limit=1G /usr/local/bin/wp "$@"
}
for _ in $(seq 120); do
  docker exec "$name" mariadb -h 127.0.0.1 -P "$port" -uroot -ptest -e 'SELECT 1' wordpress >/dev/null 2>&1 && ready=1 && break
  sleep 2
done
[ -n "${ready:-}" ] || { echo "The database did not start."; exit 1; }
wp core download --version="$version" --quiet
wp config create --dbname=wordpress --dbuser=root --dbpass=test --dbhost="127.0.0.1:$port" --quiet
wp core install --url=http://example.test --title=Acme --admin_user=admin --admin_password=test --admin_email=a@example.com --skip-email
cp -r vicevox "$site/wp-content/plugins/vicevox"
cp tests/site.php "$site/site-test.php"
wp plugin install plugin-check --activate --quiet
wp plugin activate vicevox --quiet
wp plugin check vicevox --format=table || failed=1
# After the check, because it reads the files.
[ -z "${VICEVOX_API:-}" ] || sed -i "s#https://api.vicevox.com#$VICEVOX_API#" "$site/wp-content/plugins/vicevox/includes/class-client.php"
wp eval-file site-test.php
[ -z "${failed:-}" ]
