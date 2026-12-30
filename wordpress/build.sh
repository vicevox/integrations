#!/bin/sh
# Writes the package for WordPress.org: dist/vicevox.<version>.zip with the folder vicevox/ in it.
set -eu
cd "$(dirname "$0")"
version=$(sed -n 's/^ \* Version: *//p' vicevox/vicevox.php)
grep -q "^Stable tag: $version\$" vicevox/readme.txt || { echo "readme.txt has another version than $version" >&2; exit 1; }
grep -q "^const VERSION = '$version';" vicevox/vicevox.php || { echo "VERSION is not $version" >&2; exit 1; }
mkdir -p dist
rm -f "dist/vicevox.$version.zip"
zip -qrX "dist/vicevox.$version.zip" vicevox -x '*.DS_Store'
echo "$PWD/dist/vicevox.$version.zip"
