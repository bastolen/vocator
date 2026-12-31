---
title: Make a safe copy
description: Try things out in a copy with real contacts, without sending them email.
sidebar:
  order: 5.5
---

A copy of your Vocator, such as for staging, has the same contacts, live campaigns and planned broadcasts. Without
[test mode](../use/email.md#test-mode), the copy emails those people too.

:::danger
Put test mode in `.env` before the copy starts for the first time. If you turn it on in Vocator later, live campaigns can
already have sent something.
:::

1. [Make a backup](backup.md#make-a-backup) of your Vocator, and copy both files to a new folder for the copy.

2. In that folder, install the version that you have now. It is in the old `.env`:

   ```bash
   curl -fsSL https://raw.githubusercontent.com/bastolen/vocator/production/install.sh | VOCATOR_VERSION=0.2.0 sh
   ```

   On the same server, the folder needs another name, and the copy another port.

3. Copy the line with `SECRET` from the old `.env` to the new one. Leave `PUBLIC_URL` at the address of the copy.

4. Turn on test mode in the new `.env`, with the addresses that can get email:

   ```bash
   TEST_MODE=on
   TEST_MODE_ADDRESSES='ada@example.com, example.org'
   ```

5. Put the data in the copy, and start it:

   ```bash
   docker compose up --detach --wait db
   docker compose exec -T db pg_restore -U vocator -d vocator --exit-on-error < vocator-database.dump
   docker compose run --rm -T app tar -xC / < vocator-files.tar
   docker compose up --detach --wait
   ```

6. Sign in, and look whether the bar at the top says that test mode is on. Only then add the lines in `crontab.txt` to your
   crontab.

The copy still has the keys of your mail service, and the people in it are real. Give it to as few people as the original.

:::caution
Only take test mode out of `.env` when the copy may email everyone. Vocator then pauses all live campaigns and planned
broadcasts when it starts, and you start each one again.
:::

A [plugin](../plugins/add.md) that makes its own connections has to look at test mode itself. Ask who made it, or remove it from
the copy.
