---
title: Your own domain
description: Open Vocator to other people, with https.
sidebar:
  order: 3
---

After the installation, only the computer it runs on can open Vocator. Passwords need https, so put a
web server in front of it that takes care of that.

With [Caddy](https://caddyserver.com), this is the whole configuration:

```txt title="Caddyfile"
vocator.example.com {
  reverse_proxy localhost:4000
}
```

Then set the address in `.env`, and run `docker compose up --detach`:

```bash title=".env"
PUBLIC_URL=https://vocator.example.com
```

Links in emails start with this address.

## Addresses that Vocator uses

| Address | What is there | Who can open it |
| --- | --- | --- |
| `/auth` | The login, all screens and their data | The login is open, the rest is for users |
| `/setup` | The first account | Everyone, until there is a user |
| `/assets` | The logo, fonts, styles and scripts | Everyone |
| `/api/health` | Tells a monitor whether Vocator works | Everyone |

All other addresses are free for later, such as landing pages.
