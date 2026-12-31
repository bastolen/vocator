---
title: Backup
description: Copy your data, put it back, and move to another server.
sidebar:
  order: 5
---

A backup of Vocator has three parts, and you need all of them:

| Part         | What is in it                                                                   |
| ------------ | ------------------------------------------------------------------------------- |
| The database | Contacts, emails, campaigns, users, and everything else that you see in Vocator |
| The files    | Pictures, imported files and plugins                                            |
| `.env`       | Your settings, with the `SECRET` that the database needs                        |

:::danger
Keep `.env` in another place than the other two. Someone who has all of them can sign in as anyone.
:::

## Make a backup

Run this in the folder of Vocator. It can keep running. The first line makes sure that only you can read the backup.

```bash
umask 077
docker compose exec -T db pg_dump -U vocator -Fc vocator > vocator-database.dump
docker compose run --rm -T app tar -cC / files plugins > vocator-files.tar
```

Copy both files to another computer, because a backup on the same server is lost together with it.

With [your own PostgreSQL](quick-start.md#your-own-postgresql), make a backup of its database in the way that you do for
others, and only run the second command here.

:::caution
Never copy the folder `data/database` while the database runs. That copy can be broken. `pg_dump` always works.
:::

### Every night

This line in your crontab makes a backup at 2:00, and keeps one for each day of the week:

```bash
0 2 * * * cd /path/to/vocator && mkdir -p -m 700 backup && docker compose exec -T db pg_dump -U vocator -Fc vocator > backup/database-$(date +\%u).dump && docker compose run --rm -T app tar -cC / files plugins > backup/files-$(date +\%u).tar 2> /dev/null
```

## Put a backup back

This replaces everything in Vocator with the backup, so what was saved after it is lost.

:::caution
Vocator does not remember what it sent after the backup. An email or a step of a campaign that was still waiting then can go
out again. Look at them before you start the commands again.
:::

1. Take the lines of Vocator out of your crontab with `crontab -e`, and stop Vocator:

   ```bash
   docker compose stop app
   ```

2. Is the backup of an older version? Then write that version in `.env`, as in `VOCATOR_VERSION=0.1.0`.

3. Put the database back:

   ```bash
   docker compose exec -T db dropdb -U vocator vocator
   docker compose exec -T db createdb -U vocator vocator
   docker compose exec -T db pg_restore -U vocator -d vocator --exit-on-error < vocator-database.dump
   ```

4. Put the files back:

   ```bash
   docker compose run --rm -T app sh -c 'find /files /plugins -mindepth 1 -delete && tar -xC /' < vocator-files.tar
   ```

5. Start Vocator, and look whether everything is there:

   ```bash
   docker compose up --detach --wait
   ```

6. Put the lines back in your crontab. They are in `crontab.txt`.

To try things out with the same data, [make a safe copy](safe-copy.md) instead.

## Move to another server

This also works to change from Docker volumes to folders, or the other way around, in a new folder on the same server.

1. On the old server, take the lines of Vocator out of the crontab, and stop it. Otherwise both send your emails.

   ```bash
   docker compose stop app
   ```

2. [Make a backup](#make-a-backup) there, and copy both files to a new folder on the new server.

3. In that folder, install the version that you have now. It is in the old `.env`:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/bastolen/vocator/production/install.sh | VOCATOR_VERSION=0.1.0 sh
   ```

4. Copy the line with `SECRET` from the old `.env` to the new one, and other settings that you added. Leave
   `DATABASE_PASSWORD` as it is, because the new database has its own.

5. Put the data in the new Vocator, and start it:

   ```bash
   docker compose up --detach --wait db
   docker compose exec -T db pg_restore -U vocator -d vocator --exit-on-error < vocator-database.dump
   docker compose run --rm -T app tar -xC / < vocator-files.tar
   docker compose up --detach --wait
   ```

6. Let your domain go to the new server, with a [web server](domain.md) there. Look whether everything works, and add
   `crontab.txt` to the crontab:

   ```bash
   (crontab -l 2>/dev/null; cat crontab.txt) | crontab -
   ```

Keep the old server for a few days. `docker compose down --volumes` deletes Vocator there, with all its data.
