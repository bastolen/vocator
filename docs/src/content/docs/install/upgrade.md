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

2. Get the new version and start it:

   ```bash
   git pull
   docker compose up --detach --build
   ```

Vocator updates its tables by itself when it starts.

## Go back

An older version cannot read the tables of a newer one. To go back, put the copy of the database back
and start the older version.
