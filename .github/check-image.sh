#!/usr/bin/env bash
# Builds the Docker image and tries it the way the quick start does, with install.sh and every kind of database
# and storage, in installations of its own that are removed afterwards. Also works on your own computer, next to a Vocator that already runs:
#
#   pnpm install && .github/check-image.sh
set -euo pipefail
cd "$(dirname "$0")/.."

name=vocator-check-$$
folder=$(mktemp -d)
# It uses everything that a plugin can add.
plugin=vocator-plugin-test
export VOCATOR_IMAGE=$name VOCATOR_VERSION=check
installer=$PWD/install.sh

# The deepest try is in this one, and the others only have to work.
main=$folder/$name
compose() { docker compose --project-directory "$main" "$@"; }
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
  for one in "$folder/$name"*/; do
    docker compose --project-directory "$one" down --volumes --remove-orphans > /dev/null 2>&1 || true
  done
  docker rm --force --volumes "$name-own" > /dev/null 2>&1 || true
  # The files of PostgreSQL belong to its own user.
  docker run --rm --user 0 --volume "$folder:/check" "$name:check" sh -c 'rm -rf /check/*/data' > /dev/null 2>&1 || true
  docker image rm "$name:check" > /dev/null 2>&1 || true
  rm -rf "$folder"
  exit "$status"
}
trap clean_up EXIT
trap 'exit 1' INT TERM

free_port() {
  node -e 'const s = require("node:net").createServer().listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close() })'
}

step 'Build the image'
docker build --tag "$name:check" .

step 'Build the test plugin'
pnpm --filter "$plugin" build
pnpm --filter "$plugin" pack --out "$folder/plugin.tgz"

step 'Install it with the default answers, like someone at a terminal'
port=$(free_port)
mkdir "$main"
(cd "$main" && python3 "$OLDPWD/.github/type-answers.py" "$installer" "$port") || fail 'The install script did not finish.'
[[ "$(ls -A "$main" | sort | tr '\n' ' ')" == '.env compose.yaml crontab.txt ' ]] || fail 'It did not make the right files.'
[[ -z "$(find "$main/.env" -perm +077 2> /dev/null || find "$main/.env" -perm /077)" ]] || fail 'Others can read .env.'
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
in_app ls LICENSE NOTICE PLUGIN_EXCEPTION.md LICENSES web/dist/licenses.md emails/dist/licenses.md > /dev/null || fail 'The licence texts are not in it.'
[[ "$(curl --silent --output /dev/null --write-out '%{http_code}' "$address/dev-tools")" == 404 ]] || fail 'The developer tools answer.'

step 'Run every line of the crontab'
while read -r minute hour day month weekday command; do
  [[ "$minute" == '#' ]] || sh -c "$command" < /dev/null || fail "This line of the crontab fails: $command"
done < "$main/crontab.txt"

step 'Make a backup and put it back, as in the documentation'
in_app sh -c 'echo kept > /files/kept'
compose exec -T db pg_dump -U vocator -Fc vocator < /dev/null > "$folder/database.dump"
compose run --rm -T app tar -cC / files plugins < /dev/null > "$folder/files.tar"
in_app sh -c 'rm /files/kept; echo new > /files/new'
compose exec -T db psql -U vocator -c 'create table added_later ()' < /dev/null > /dev/null
compose stop app
compose exec -T db dropdb -U vocator vocator < /dev/null
compose exec -T db createdb -U vocator vocator < /dev/null
compose exec -T db pg_restore -U vocator -d vocator --exit-on-error < "$folder/database.dump"
compose run --rm -T app sh -c 'find /files /plugins -mindepth 1 -delete && tar -xC /' < "$folder/files.tar"
compose up --detach --wait
[[ "$(in_app sh -c 'cat /files/kept; ls /files')" == kept*kept* ]] || fail 'The files did not come back.'
in_app test ! -e /files/new || fail 'A file from after the backup is still there.'
[[ "$(compose exec -T db psql -U vocator -Atc "select to_regclass('added_later') is null" < /dev/null)" == t ]] ||
  fail 'The database is not the one of the backup.'

step 'Refuse a second installation with the same name'
mkdir -p "$folder/other/$name"
if (cd "$folder/other/$name" && VOCATOR_ASK=no sh "$installer") > /dev/null 2>&1; then fail 'It took over the first one.'; fi

# A PostgreSQL that is not in the installations: on this computer, and at another address.
step 'Install every kind of database, storage and email, next to each other'
own_port=$(free_port)
if [[ "$(docker info --format '{{.OperatingSystem}}')" == 'Docker Desktop'* ]]; then
  elsewhere=host.docker.internal
  publish=127.0.0.1:$own_port:5432
else
  # The address of this computer for containers, which is no localhost.
  elsewhere=$(docker network inspect bridge --format '{{(index .IPAM.Config 0).Gateway}}')
  publish=$own_port:5432
fi
docker run --detach --name "$name-own" --publish "$publish" --env POSTGRES_PASSWORD=own postgres:18 > /dev/null
# Over the network, because it also runs for a moment without one while it makes its files.
until docker exec "$name-own" pg_isready --host 127.0.0.1 --quiet; do sleep 0.5; done

try() {
  local number=$1 database=$2 storage=$3 email=$4 one=$folder/$name-$1 port
  port=$(free_port)
  mkdir "$one"
  cd "$one"
  export VOCATOR_ASK=no VOCATOR_PORT=$port VOCATOR_STORAGE=$storage VOCATOR_EMAIL=$email VOCATOR_DATABASE=own
  export VOCATOR_SMTP_HOST=smtp.example.com VOCATOR_SMTP_USER=name@example.com VOCATOR_SMTP_PASSWORD="a'\$ #1"
  export VOCATOR_SES_ACCESS_KEY_ID=AKIAEXAMPLE000000000 VOCATOR_SES_SECRET_ACCESS_KEY=not/a+real/secret0000
  export VOCATOR_MAILJET_API_KEY=notarealkey00000 VOCATOR_MAILJET_SECRET_KEY=notarealsecret00 VOCATOR_MAIL_FROM='Vocator <vocator@example.com>'
  case $database in
    docker) export VOCATOR_DATABASE=docker ;;
    here) export VOCATOR_DATABASE_URL=postgres://postgres:own@localhost:$own_port/try_$number ;;
    elsewhere) export VOCATOR_DATABASE_URL=postgres://postgres:own@$elsewhere:$own_port/try_$number ;;
  esac
  [[ $database == docker ]] || docker exec "$name-own" createdb --username postgres "try_$number"
  sh "$installer"
  docker compose run --rm -T app vocator database:migrate < /dev/null
  docker compose up --detach --wait
  curl --fail --silent --show-error "http://localhost:$port/api/health"
  docker compose exec -T app sh -c 'touch /files/file /plugins/file' < /dev/null
  [[ $storage != folders || -e data/files/file ]]
  docker compose exec -T app printenv SMTP_URL SES_REGION MAILJET_API_KEY MAIL_FROM < /dev/null || true
}
number=0
running=()
for kind in 'docker volumes smtp' 'docker folders ses' 'here volumes mailjet' 'here folders later' 'elsewhere volumes smtp' 'elsewhere folders mailjet'; do
  number=$((number + 1))
  # shellcheck disable=SC2086
  (set -e; try $number $kind) > "$folder/$number.log" 2>&1 &
  running+=("$!:$number:$kind")
done
for one in "${running[@]}"; do
  IFS=: read -r process number kind <<< "$one"
  if wait "$process"; then
    echo "  ✓ $kind"
  else
    cat "$folder/$number.log"
    fail "This one does not work: $kind"
  fi
done

echo '✓ The image and the install script work.'
