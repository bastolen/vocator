---
title: Your own domain
description: Open Vocator to other people, with https.
sidebar:
  order: 3
---

After the installation, only the computer it runs on can open Vocator. Passwords need https, so put a
web server in front of it that takes care of that.

1. Let your domain go to the server, with an A or AAAA record in its DNS.

2. Set the address in `.env`, if you did not give it to the [install script](quick-start.md):

   ```bash title=".env"
   PUBLIC_URL=https://vocator.example.com
   ```

   Then run `docker compose up --detach`. Links in emails start with this address.

3. Set up the web server, with [Caddy](#caddy) or [nginx](#nginx). It runs on the same server as Vocator, outside Docker.

## Caddy

With [Caddy](https://caddyserver.com), this is the whole configuration. It gets the certificate for https by itself:

```txt title="Caddyfile"
vocator.example.com {
  reverse_proxy localhost:4000
}
```

## nginx

Put this in `/etc/nginx/conf.d/vocator.conf`, with your own domain and port:

```nginx title="/etc/nginx/conf.d/vocator.conf"
server {
  listen 80;
  listen [::]:80;
  server_name vocator.example.com;

  # Themes can be up to 20 MB. Without this line, nginx refuses everything above 1 MB.
  client_max_body_size 25m;

  location / {
    proxy_pass http://127.0.0.1:4000;
    proxy_set_header Host $host;
    # The address of the visitor, and whether they came over https.
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

Then load it, and let [certbot](https://certbot.eff.org) get a certificate. It adds https to this file, sends
visitors from http to https, and renews the certificate in time:

```bash
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d vocator.example.com
```

The [API](../api/start.md) refuses requests that did not come over https. It sees that in `X-Forwarded-Proto`, which Caddy
sends by itself.

## An address for landing pages

[Landing pages](../use/pages.md) are at the same address, unless you give them one of their own. They need that for
[a tag manager](../use/website-tracking.md#a-tag-manager-on-landing-pages). Point another domain at the same server, and let
it go to the same Vocator:

```txt title="Caddyfile"
vocator.example.com, pages.example.com {
  reverse_proxy localhost:4000
}
```

With nginx, add the domain to `server_name` and to the `certbot` command. The web server has to pass on the name of the domain, as both examples above do.

Then an administrator fills in the address in **Settings**, **Websites**. Or put it in `.env`:

```bash title=".env"
PAGES_URL=https://pages.example.com
```

Vocator does not check the address in `.env`, so first open `https://pages.example.com/.well-known/vocator`. When you see a
line of letters and numbers there, the domain is right. At this address, there are only landing pages with their pictures,
forms and scripts. Nobody can sign in there.

## The address of a visitor

Vocator limits how often one IP address can try to sign in. The web server in front of it passes that
address on in `X-Forwarded-For`, as in the examples above. Vocator uses the last address in it, and
only when the web server is on the same computer or in a private network. A visitor can make up the
rest.

With one more service in front of your web server, such as Cloudflare, the last address is the one of
that service, and visitors then share the limit. Choose the header of that service in **Settings**,
under **Server**, on the tab **Network**. See
[where Vocator reads the address](ip-addresses.md#where-vocator-reads-the-address).

On the same page you can let only [some IP addresses](ip-addresses.md) open Vocator.

## Addresses that Vocator uses

| Address                                   | What is there                                                                                  | Who can open it                                                                                                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `/auth`                                   | The login, all screens and their data                                                          | The login is open, the rest is for users. You can close it for [other IP addresses](ip-addresses.md)                                            |
| `/setup`                                  | The [first account](setup.md)                                                                  | Everyone, until there is a user. After that the address is free                                                                                 |
| `/assets`                                 | The logo, fonts, styles and scripts                                                            | Everyone                                                                                                                                        |
| `/v`                                      | An email in the browser                                                                        | Everyone who has the address, which is only in that email                                                                                       |
| `/r`                                      | The links in emails, which count a [click](../use/emails.md#clicks) and send people on         | Everyone who has the address                                                                                                                    |
| `/unsubscribe`                            | Where people [unsubscribe](../use/emails.md#the-link-to-unsubscribe)                           | Everyone who has the address, which is only in their email                                                                                      |
| `/webhooks`                               | The [reports of your mail service](../use/email.md#bounces-and-spam-reports)                   | Who has the address, which has a secret in it                                                                                                   |
| `/vo.js`                                  | The script of [website tracking](../use/website-tracking.md), which also sends the views there | Everyone. Only websites in your list can send views                                                                                             |
| `/e`                                      | [Forms](../use/forms.md), and the script that shows them on a website                          | Everyone. You can choose [which websites](../use/forms.md#allowed-websites) show them                                                           |
| `/media`                                  | The pictures, PDFs and icons in emails, forms and landing pages                                | Everyone who has the address of a file. There is no list of them. What is in the [bin](../use/bin.md#files) is only for people who see it there |
| `/api/v1`                                 | The [API](../api/start.md) for other systems                                                   | Apps with a key or a token                                                                                                                      |
| `/api/oauth`                              | Where apps get a token of [OAuth](../api/oauth.md)                                             | Apps with a secret, or with a code from a user                                                                                                  |
| `/.well-known/oauth-authorization-server` | Tells apps where OAuth is                                                                      | Everyone                                                                                                                                        |
| `/.well-known/vocator`                    | Tells Vocator whether [another domain](#an-address-for-landing-pages) comes to it              | Everyone                                                                                                                                        |
| `/api/health`                             | Tells a monitor whether Vocator works                                                          | Everyone                                                                                                                                        |
| `/robots.txt` and `/sitemap.xml`          | Tell search engines which landing pages there are                                              | Everyone                                                                                                                                        |

All other addresses are for your [landing pages](../use/pages.md).
