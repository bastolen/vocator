---
title: Quick start
description: Install Vocator with Docker and make the first account.
sidebar:
  order: 1
---

You need a server or computer with [Docker](https://docs.docker.com/get-started/get-docker/) and Docker Compose, and
[2 GB of memory](#memory).

1. Make a folder for Vocator, and run the install script in it:

   ```bash
   mkdir vocator && cd vocator
   curl -fsSL https://raw.githubusercontent.com/bastolen/vocator/production/install.sh | sh
   ```

   It asks a [few questions](#the-questions). Press Enter to take the answer between the brackets.

2. Make the tables in the database:

   ```bash
   docker compose run --rm app vocator database:migrate
   ```

3. Start Vocator. This waits until it works:

   ```bash
   docker compose up --detach --wait
   ```

4. Open the address that you chose, such as http://localhost:4000, and make your own account. You are the first administrator.

   :::caution
   Make your account right away. Until there is one, anyone who can open the address can become the
   administrator.
   :::

   The [setup](setup.md) then takes you through the first settings.

5. Add the lines in `crontab.txt` to your crontab. Without them, segments stay as they are, campaigns do nothing and
   broadcasts only go out while someone keeps the page open:

   ```bash
   (crontab -l 2>/dev/null; cat crontab.txt) | crontab -
   ```

## What the script does

It writes these files, and starts nothing. It never replaces a file, so it only works in a folder without them.

| File           | What is in it                                                                                   |
| -------------- | ----------------------------------------------------------------------------------------------- |
| `compose.yaml` | What Docker runs. The installation gets the name of the folder                                  |
| `.env`         | Your [settings](settings.md), with new secrets. Keep it to yourself                             |
| `crontab.txt`  | The [commands that run on a schedule](commands.md#run-commands-on-a-schedule), for your crontab |
| `data`         | Only when you choose folders: the database, files and plugins                                   |

To read the script first, open [install.sh](https://github.com/bastolen/vocator/blob/production/install.sh).

For a second Vocator on the same server, run it in another folder with another name, and choose another port.

## The questions

| Question                | Without an answer       | Variable                 | Good to know                                                                                                 |
| ----------------------- | ----------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Port                    | `4000`                  | `VOCATOR_PORT`           | Only this server can open it. A [web server](domain.md) in front of it lets others in                        |
| Address                 | `http://localhost:4000` | `VOCATOR_URL`            | Any other address needs `https`                                                                              |
| PostgreSQL              | `docker`                | `VOCATOR_DATABASE`       | `docker` makes a new one, and `own` uses [yours](#your-own-postgresql)                                       |
| Its address             |                         | `VOCATOR_DATABASE_URL`   | Only with `own`                                                                                              |
| Where the data goes     | `volumes`               | `VOCATOR_STORAGE`        | `folders` makes a folder `data` next to `compose.yaml`                                                       |
| Email                   | `later`                 | `VOCATOR_EMAIL`          | `smtp`, `ses` or `mailjet` puts it in `.env`. You can also [set it up in Vocator](../use/email.md)           |
| Lines for the crontab   | `yes`                   | `VOCATOR_CRONTAB`        | `yes` or `no`                                                                                                |
| How many times per hour | `12`                    | `VOCATOR_TIMES_PER_HOUR` | A number that divides an hour evenly, from 1 to 60. With `12`, an email that waits goes out within 5 minutes |

To install without questions, give your answers in these variables, and `VOCATOR_ASK=no`:

```bash
curl -fsSL https://raw.githubusercontent.com/bastolen/vocator/production/install.sh |
  VOCATOR_ASK=no VOCATOR_URL=https://vocator.example.com VOCATOR_STORAGE=folders sh
```

The script stops at an answer that is not right, and says what is wrong with it. For email there are also
`VOCATOR_MAIL_FROM`, and:

| Service   | Variables                                                                                 |
| --------- | ----------------------------------------------------------------------------------------- |
| `smtp`    | `VOCATOR_SMTP_HOST`, `VOCATOR_SMTP_PORT`, `VOCATOR_SMTP_USER` and `VOCATOR_SMTP_PASSWORD` |
| `ses`     | `VOCATOR_SES_REGION`, `VOCATOR_SES_ACCESS_KEY_ID` and `VOCATOR_SES_SECRET_ACCESS_KEY`     |
| `mailjet` | `VOCATOR_MAILJET_API_KEY` and `VOCATOR_MAILJET_SECRET_KEY`                                |

## Your own PostgreSQL

Vocator needs PostgreSQL 18 or newer, and an empty database that is there already. Give its address as
`postgres://name:password@host:5432/database`. Write other characters than letters and digits in the password as `%`,
such as `%40` for `@`.

It can run on another server, or on this one outside Docker. For one on this server, write `localhost`. On Linux,
Vocator then uses the network of the server, so your PostgreSQL does not have to listen to anyone else.

Vocator does not need a superuser. As an administrator of your PostgreSQL, make a user that can only use this
database:

```sql
create role vocator login password 'a-long-password';
create database vocator owner vocator;
```

Its address is then `postgres://vocator:a-long-password@localhost:5432/vocator`. Vocator makes its own tables in it, and
the extension `pg_trgm`, which comes with PostgreSQL. On some systems that is in a package of its own, such as
`postgresql18-contrib`.

## Memory

| What runs                             | Memory       |
| ------------------------------------- | ------------ |
| Vocator                               | About 210 MB |
| The PostgreSQL in Docker              | 50 to 200 MB |
| Each command, for as long as it takes | About 270 MB |

These were measured with up to 114,000 contacts. With the usual crontab, at most two commands start together, so
2 GB is enough for a server with only Vocator. With more than 12 times per hour, more commands can run at
once. Take 4 GB then.

## What is next

- [Open it to other people](domain.md), with your own domain and https.
- [Set up email](settings.md#email), so Vocator can send invitations.
- [Make a backup every night](backup.md#every-night).
- [Invite people](../use/users.md).
