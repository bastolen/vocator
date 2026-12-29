---
title: Upgrade
description: Get a new version, and go back when you need to.
sidebar:
  order: 4
---

Vocator never updates by itself. `VOCATOR_VERSION` in `.env` names the exact version that runs.

1. Read the [release notes](https://github.com/bastolen/vocator/releases) of every version after yours.

2. Write the new version in `.env`, as in `VOCATOR_VERSION=0.2.0`, and get it. Vocator keeps running:

   ```bash
   docker compose pull app
   ```

3. Stop Vocator, and [make a backup](backup.md):

   ```bash
   docker compose stop app
   umask 077
   docker compose exec -T db pg_dump -U vocator -Fc vocator > vocator-database.dump
   docker compose run --rm -T app tar -cC / files plugins > vocator-files.tar
   ```

4. Update the tables, also those of plugins:

   ```bash
   docker compose run --rm app vocator database:migrate
   ```

5. Start it. This waits until Vocator works:

   ```bash
   docker compose up --detach --wait
   ```

Only step 4 changes the tables. If it does not work, it says why and leaves the tables as they were. Without step 4,
Vocator does not start, and `docker compose logs app` names the command.

While Vocator is stopped, the commands in your crontab fail, and cron may send you an email about that. They go on
in the next round.

## Go back

An older version cannot use the tables of a newer one, and says so when you start it. So go back with the backup of
step 3: write the old version in `.env`, and [put the backup back](backup.md#put-a-backup-back). What was saved after
the upgrade is lost.

When step 4 did not work, the tables did not change. Then only write the old version in `.env`, and run
`docker compose up --detach --wait`.
