---
title: Upgrade
description: Make a copy of the database and get a new version.
sidebar:
  order: 4
---

1. Make a copy of the database:

   ```bash
   docker compose exec -T db pg_dump -U vocator vocator > vocator-backup.sql
   ```

   Everything is in this one file, also the pictures of your emails. Keep `.env` too, but
   [not in the same place](settings.md).

2. Get the new version, and stop the old one:

   ```bash
   git pull
   docker compose build
   docker compose stop app
   ```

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

An older version cannot use the tables of a newer one, and says so when you start it. To go back, put the copy of the database back
and start the older version.
