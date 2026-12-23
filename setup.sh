#!/bin/sh
# Makes the settings file .env, with a new secret and database password. Keeps one that is there.
set -eu
cd "$(dirname "$0")"

if [ -e .env ]; then
  echo "There is already a file named .env, so nothing is changed."
  exit
fi

random() {
  openssl rand -hex 32
}

secret=$(random)
password=$(random)
umask 077
sed -e "s/^SECRET=$/SECRET=$secret/" -e "s/^DATABASE_PASSWORD=$/DATABASE_PASSWORD=$password/" .env.example > .env
echo "Made .env. Look inside for the other settings."
