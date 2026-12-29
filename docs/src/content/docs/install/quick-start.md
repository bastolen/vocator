---
title: Quick start
description: Install Vocator with Docker and make the first account.
sidebar:
  order: 1
---

You need [Docker](https://docs.docker.com/get-started/get-docker/) with Compose, and Git.

1. Get Vocator and make the file with your settings:

   ```bash
   git clone https://github.com/bastolen/vocator.git
   cd vocator
   ./setup.sh
   ```

2. Make the tables in the database. The first time takes a few minutes, because this also builds Vocator.

   ```bash
   docker compose run --rm app vocator database:migrate
   ```

3. Start it. This waits until Vocator works.

   ```bash
   docker compose up --detach --wait
   ```

4. Open http://localhost:4000 and make your own account. You are the first administrator.

:::caution
Make your account right away. Until there is one, anyone who can open the address can become the
administrator. After that, the setup is closed.
:::

## What is next

- [Put the commands on a schedule](commands.md#run-commands-on-a-schedule) that you need, and always `cleanup:run`.
- [Open it to other people](domain.md), with your own domain and https.
- [Set up email](settings.md#email), so Vocator can send invitations.
- [Invite people](../use/users.md).
