---
title: Upgrade
description: Make a copy of your data and get a new version.
sidebar:
  order: 4
---

1. Read the [release notes](https://github.com/bastolen/vocator/releases), and write the new version in `.env`, such
   as `VOCATOR_VERSION=0.2.0`. Then get it, and stop the old one:

   ```bash
   docker compose pull
   docker compose stop app
   ```

2. Make a copy of the database, and one of the pictures and imported files:

   ```bash
   docker compose exec -T db pg_dump -U vocator vocator > vocator-backup.sql
   docker compose run --rm -T app tar -cC /files . > vocator-files.tar
   ```

   The two belong together, so make them at the same moment. Keep `.env` too, but
   [not in the same place](settings.md).

3. Update the tables, also those of plugins:

   ```bash
   docker compose run --rm app vocator database:migrate
   ```

4. Start it. This waits until Vocator works:

   ```bash
   docker compose up --detach --wait
   ```

Only step 3 changes the tables. If it does not work, it says why and leaves the tables as they were. Without step 3,
Vocator does not start, and `docker compose logs app` names the command.

## Go back

An older version cannot use the tables of a newer one, and says so when you start it. To go back, put the copies of the
database and the files back and start the older version.
