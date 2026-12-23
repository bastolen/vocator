---
title: Settings
description: Everything you can set in the .env file.
sidebar:
  order: 2
---

The settings of the server are in the file `.env`, which `./setup.sh` makes. After a change, run:

```bash
docker compose up --detach
```

| Setting | What it is | Without it |
| --- | --- | --- |
| `SECRET` | Signs the login cookies. At least 32 random characters. See [a new secret](#a-new-secret) before you change it | Vocator does not start |
| `DATABASE_PASSWORD` | The password of the database. Only letters and digits | Vocator does not start |
| `PUBLIC_URL` | The address people open Vocator at. Passkeys belong to its domain, so with another domain people add new ones | `http://localhost` with the port |
| `ORGANISATION` | The name of your organisation, for the login screen and the emails | No name |
| `PORT` | The port on the server | `4000` |
| `SMTP_URL` | The mail server | No email |
| `MAIL_FROM` | The sender of the emails | No email |
| `ACTIVITY_DAYS` | After how many days an entry of the [activity log](../use/activity.md) is deleted. 1 or more | `31` |

Put single quotes around a value with a `$`, a `#` or a space in it.

:::danger
Keep `.env` to yourself, and apart from copies of the database. Someone who has both can sign in as
anyone.
:::

## A new secret

Use a new `SECRET` when someone may have seen the old one. Make one with `openssl rand -hex 32`, and
keep the old one behind it. Each has a number in front, and the new one comes first:

```bash
SECRET=2:the-new-secret,1:the-old-secret
```

A secret that had no number yet is number 1. After `docker compose up --detach`, Vocator has encrypted
everything with the new secret. You can then take the old one out, and leave `2:` in front of the new
one.

| | After a new secret |
| --- | --- |
| Passwords, passkeys and links in emails | Keep working |
| Authenticator apps and backup codes | Keep working, if the old secret was still there at the first start |
| Everyone who is signed in | Signs in again |

Without the old secret, authenticator apps and backup codes stop working. An administrator can then
reset the second step of others, and [a command on the server](commands.md#take-away-a-second-step)
does it for an administrator.

## Email

Vocator sends invitations and links for a new password. It needs a mail server and a sender:

```bash title=".env"
SMTP_URL='smtp://name:password@smtp.example.com:587'
MAIL_FROM='Vocator <vocator@example.com>'
```

Vocator only sends them over an encrypted connection. `smtps://`, often with port 465, is encrypted
from the start. With `smtp://`, often with port 587, the mail server has to switch to encryption
first. Only a mail server on the same computer can do without. For a Vocator in Docker, every mail
server is on another computer.

Settings after a `?` are not allowed, because they can switch off the encryption. Write a `?` in the
password as `%3F`.

Without a mail server Vocator works too. Administrators then copy the links and pass them on
themselves.

## The database

Nothing outside Docker can reach the database. To look inside:

```bash
docker compose exec db psql -U vocator
```

When you run Vocator without Docker, set `DATABASE_URL` in `.env` to the address of your own
PostgreSQL.

## Change the database password

PostgreSQL only reads `DATABASE_PASSWORD` when it starts for the first time. To change it later:

1. Type the new password here:

   ```bash
   docker compose exec db psql -U vocator -c '\password'
   ```

2. Put the same password in `.env`.
3. Run `docker compose up --detach`.
