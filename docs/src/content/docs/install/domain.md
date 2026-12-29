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

The [API](../api/start.md) refuses requests that did not come over https. It sees that in the header
`X-Forwarded-Proto`, which Caddy sends by itself. In nginx, add
`proxy_set_header X-Forwarded-Proto $scheme;`.

## The address of a visitor

Vocator limits how often one IP address can try to sign in. The web server in front of it passes that
address on in `X-Forwarded-For`, as Caddy does by itself. Vocator uses the last address in it, and
only when the web server is on the same computer or in a private network. A visitor can make up the
rest.

With one more service in front of your web server, such as Cloudflare, the last address is the one of
that service, and visitors then share the limit. Choose the header of that service in **Settings**,
under **Server**, on the tab **Network**. See
[where Vocator reads the address](ip-addresses.md#where-vocator-reads-the-address).

On the same page you can let only [some IP addresses](ip-addresses.md) open Vocator.

## Addresses that Vocator uses

| Address                                   | What is there                                                                                  | Who can open it                                                                                      |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `/auth`                                   | The login, all screens and their data                                                          | The login is open, the rest is for users. You can close it for [other IP addresses](ip-addresses.md) |
| `/setup`                                  | The first account                                                                              | Everyone, until there is a user. After that the address is free                                      |
| `/assets`                                 | The logo, fonts, styles and scripts                                                            | Everyone                                                                                             |
| `/v`                                      | An email in the browser                                                                        | Everyone who has the address, which is only in that email                                            |
| `/r`                                      | The links in emails, which count a [click](../use/emails.md#clicks) and send people on         | Everyone who has the address                                                                         |
| `/unsubscribe`                            | Where people [unsubscribe](../use/emails.md#the-link-to-unsubscribe)                           | Everyone who has the address, which is only in their email                                           |
| `/webhooks`                               | The [reports of your mail service](../use/email.md#bounces-and-spam-reports)                   | Who has the address, which has a secret in it                                                        |
| `/vo.js`                                  | The script of [website tracking](../use/website-tracking.md), which also sends the views there | Everyone. Only websites in your list can send views                                                  |
| `/media`                                  | The pictures and icons in emails                                                               | Everyone who has the address of a picture. There is no list of them                                  |
| `/api/v1`                                 | The [API](../api/start.md) for other systems                                                   | Apps with a key or a token                                                                           |
| `/api/oauth`                              | Where apps get a token of [OAuth](../api/oauth.md)                                             | Apps with a secret, or with a code from a user                                                       |
| `/.well-known/oauth-authorization-server` | Tells apps where OAuth is                                                                      | Everyone                                                                                             |
| `/api/health`                             | Tells a monitor whether Vocator works                                                          | Everyone                                                                                             |

All other addresses are free for later, such as landing pages.
