#!/usr/bin/env bash
# Builds the Docker image and tries it the way the quick start does, in an installation of its own that is
# removed afterwards. Also works on your own computer, next to a Vocator that already runs:
#
#   pnpm install && .github/check-image.sh
set -euo pipefail
cd "$(dirname "$0")/.."

name=vocator-check-$$
folder=$(mktemp -d)
plugin=vocator-plugin-hello

compose() { docker compose --project-name "$name" --project-directory "$folder" "$@"; }
in_app() { compose exec -T app "$@" < /dev/null; }
step() { echo "• $1"; }
fail() {
  echo "✗ $1" >&2
  exit 1
}

clean_up() {
  status=$?
  if ((status != 0)); then
    compose ps --all || true
    compose logs --tail 60 || true
  fi
  compose down --volumes --remove-orphans > /dev/null 2>&1 || true
  docker image rm "$name" > /dev/null 2>&1 || true
  rm -rf "$folder"
  exit "$status"
}
trap clean_up EXIT
trap 'exit 1' INT TERM

step 'Build the image'
docker build --tag "$name" .

step 'Build the example plugin'
pnpm --filter "$plugin" build
pnpm --filter "$plugin" pack --out "$folder/plugin.tgz"

# The same files as an installation has, only with the image that was just built.
cp compose.yaml setup.sh .env.example "$folder"
cat > "$folder/compose.override.yaml" <<YAML
services:
  app:
    image: $name
    build: !reset null
YAML
"$folder/setup.sh"
port=$(node -e 'const s = require("node:net").createServer().listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close() })')
echo "PORT=$port" >> "$folder/.env"
address=http://localhost:$port

step 'Refuse to start without tables, and say what to do'
if compose up --detach --wait > /dev/null 2>&1; then fail 'It started without tables.'; fi
[[ "$(compose logs app)" == *'vocator database:migrate'* ]] || fail 'It does not name the command that makes the tables.'
compose stop app > /dev/null 2>&1

step 'Make the tables and start'
compose run --rm -T app vocator database:migrate < /dev/null
compose up --detach --wait
curl --fail --silent --show-error "$address/api/health" > /dev/null
[[ "$(curl --fail --silent --show-error --location --header 'Accept: text/html' "$address/")" == *'<div id="root"'* ]] || fail 'The app does not open.'

step 'Run commands, as vocator and as pnpm'
[[ "$(in_app vocator --version)" == "$(node -p 'require("./package.json").version')" ]] || fail 'It does not know its version.'
[[ "$(in_app vocator admin:create --email ada@example.com --name Ada --link)" == *"$address/"* ]] || fail 'admin:create gives no link.'
in_app pnpm segment:update

step 'Add a plugin'
compose exec -T app sh -c 'cat > /plugins/plugin.tgz' < "$folder/plugin.tgz"
in_app vocator plugin:add /plugins/plugin.tgz
in_app vocator database:migrate
compose restart app
compose up --detach --wait
[[ "$(in_app vocator plugin:list)" == *"$plugin"* ]] || fail 'The plugin is not in the list.'
[[ "$(compose logs app)" != *'did not start'* ]] || fail 'The plugin did not start.'

step 'Check what the image may do, and what is in it'
[[ "$(in_app id -u)" != 0 ]] || fail 'It runs as root.'
if in_app sh -c 'touch /app/file' 2> /dev/null; then fail 'It can write to its own code.'; fi
in_app sh -c 'touch /files/file && rm /files/file' || fail 'It cannot save pictures.'
in_app grep -Eq '^CapEff:\s*0+$' /proc/self/status || fail 'It has rights that it does not need.'
# Everything that only developers use. development-place.ts stays, because the build of the screens reads it.
extra=$(in_app find /app -path '*/node_modules' -prune -o \( -name '*.test.*' -o -name 'testing*' -o -name fixtures \
  -o -name 'dev-tools*' -o -name dev.ts -o -name 'development*' -o -name examples.ts -o -name reset.ts -o -name '.env*' \) -print |
  grep -v '/development-place.ts$' || true)
[[ -z "$extra" ]] || fail "These files do not belong in the image: $extra"
[[ "$(curl --silent --output /dev/null --write-out '%{http_code}' "$address/dev-tools")" == 404 ]] || fail 'The developer tools answer.'

echo '✓ The image works.'
