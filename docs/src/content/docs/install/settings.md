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
| `SECRET` | Signs the login cookies. At least 32 random characters. With a new one, everyone signs in again | Vocator does not start |
| `DATABASE_PASSWORD` | The password of the database. Only letters and digits | Vocator does not start |
| `PUBLIC_URL` | The address people open Vocator at | `http://localhost` with the port |
| `ORGANISATION` | The name of your organisation, for the login screen and the emails | No name |
| `PORT` | The port on the server | `4000` |
| `SMTP_URL` | The mail server | No email |
| `MAIL_FROM` | The sender of the emails | No email |

Put single quotes around a value with a `$`, a `#` or a space in it.

:::danger
Keep `.env` to yourself, and apart from copies of the database. Someone who has both can sign in as
anyone.
:::

## Email

Vocator sends invitations and links for a new password. It needs a mail server and a sender:

```bash title=".env"
SMTP_URL='smtp://name:password@smtp.example.com:587'
MAIL_FROM='Vocator <vocator@example.com>'
```

Without them Vocator works too. Administrators then copy the links and pass them on themselves.

## Change the database password

PostgreSQL only reads `DATABASE_PASSWORD` when it starts for the first time. To change it later:

1. Type the new password here:

   ```bash
   docker compose exec db psql -U vocator -c '\password'
   ```

2. Put the same password in `.env`.
3. Run `docker compose up --detach`.
