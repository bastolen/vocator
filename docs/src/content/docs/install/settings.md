---
title: Settings
description: Everything you can set in the .env file.
sidebar:
  order: 2
---

Administrators choose most settings in Vocator, under **Settings**, such as how it [sends email](../use/email.md). You can
also put them in `.env`. The last column of the table says which ones are in both. **What is in `.env` always wins.** Vocator then shows it, but nobody can change
it there. What was saved in Vocator stays, and counts again after you take the line out of `.env`.

The settings of the server are in the file `.env`, which the [install script](quick-start.md) makes. After a change, run:

```bash
docker compose up --detach
```

Administrators see what is in `.env` now in **Settings**, under **Server**. That page also shows the version, the
[commands on a schedule](commands.md) that failed or never ran, and the size of the database. Passwords, keys and other
secrets never leave the server, so it only says that they are set.

| Setting                                                       | What it is                                                                                                                                                                          | Without it                                                                    |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `SECRET`                                                      | Signs the login cookies. At least 32 random characters. See [a new secret](#a-new-secret) before you change it                                                                      | Vocator does not start                                                        |
| `DATABASE_PASSWORD`                                           | Only with the PostgreSQL in Docker: its password. Only letters and digits. See [how to change it](#change-the-database-password)                                                    | Vocator does not start                                                        |
| `VOCATOR_VERSION`                                             | Only with Docker: the version that runs. See [upgrade](upgrade.md) before you change it                                                                                             | Docker does not start Vocator                                                 |
| `PUBLIC_URL`                                                  | The address people open Vocator at. Passkeys belong to its domain, so with another domain people add new ones                                                                       | `http://localhost` with the port                                              |
| `PORT`                                                        | The port on the server                                                                                                                                                              | `4000`                                                                        |
| `DATABASE_URL`                                                | Only with your own PostgreSQL: its address, such as `postgres://name:password@db.example.com:5432/vocator`                                                                          | Vocator does not start                                                        |
| `FILES_DIR`                                                   | Only without Docker: the folder for pictures, PDFs and imported files. Vocator has to be able to write there. Make copies of it together with the database                          | `files`, in the folder of Vocator                                             |
| `SMTP_URL`                                                    | The mail server. Needs `MAIL_FROM` too                                                                                                                                              | The one in **Settings**, **Email**                                            |
| `SES_REGION`, `SES_ACCESS_KEY_ID` and `SES_SECRET_ACCESS_KEY` | [Amazon SES](#amazon-ses), in the place of a mail server. Needs `MAIL_FROM` too                                                                                                     | The one in **Settings**, **Email**                                            |
| `MAILJET_API_KEY` and `MAILJET_SECRET_KEY`                    | [Mailjet](#mailjet), in the place of a mail server. Needs `MAIL_FROM` too                                                                                                           | The one in **Settings**, **Email**                                            |
| `MAIL_FROM`                                                   | The first [sender](../use/email.md#senders) of the emails                                                                                                                           | The one in **Settings**, **Email**                                            |
| `MAIL_DKIM_RECORD`                                            | With SMTP, the [name of the DKIM record](../use/email.md#with-smtp) for the sender in `MAIL_FROM`, such as `mail._domainkey.example.com`                                            | The one in **Settings**, **Email**                                            |
| `MAIL_BOUNCE_ADDRESS`                                         | With `SMTP_URL`, the address of the [mailbox for bounces](../use/email.md#with-smtp-a-mailbox-for-bounces). Set `MAIL_BOUNCE_MAILBOX` too                                           | The one in **Settings**, **Email**                                            |
| `MAIL_BOUNCE_MAILBOX`                                         | How to read that mailbox, such as `imaps://name:password@imap.example.com`. Write an `@` in the name as `%40`, and other characters as in `SMTP_URL`. Set `MAIL_BOUNCE_ADDRESS` too | The one in **Settings**, **Email**                                            |
| `MAIL_PER_SECOND`                                             | The [most emails per second](../use/email.md#sending-speed) to contacts, from 1 to 1000                                                                                             | The one in **Settings**, **Email**, **Defaults**, or 10                       |
| `MAIL_LIMIT_EMAILS`                                           | The most marketing emails per person of the [frequency limit](../use/email.md#frequency-limit), from 1 to 100, or `0` for no limit. Set `MAIL_LIMIT_DAYS` too                       | The one in **Settings**, **Email**, **Defaults**, or no limit                 |
| `MAIL_LIMIT_DAYS`                                             | In how many days, from 1 to 365. Set `MAIL_LIMIT_EMAILS` too                                                                                                                        | The one in **Settings**, **Email**, **Defaults**                              |
| `MAIL_OPENS`                                                  | How [opens](../use/email.md#opens-and-clicks) of emails to contacts count: `person`, `totals` or `off`                                                                              | The one in **Settings**, **Email**, **Defaults**, or `totals`                 |
| `MAIL_CLICKS`                                                 | Whether new emails follow [clicks](../use/email.md#opens-and-clicks): `on` or `off`                                                                                                 | The one in **Settings**, **Email**, **Defaults**, or `on`                     |
| `TEST_MODE`                                                   | Whether [test mode](../use/email.md#test-mode) is `on` or `off`. The next two only count together with it                                                                           | The one in **Settings**, **Email**, **Test mode**, or `off`                   |
| `TEST_MODE_ADDRESSES`                                         | Who can get email in test mode, such as `ada@example.com, example.org, *.example.net`                                                                                               | Nobody                                                                        |
| `TEST_MODE_SEND_DATA`                                         | Whether campaigns and plugins still send data to other systems in test mode: `on` or `off`                                                                                          | `off`                                                                         |
| `ACTIVITY_DAYS`                                               | After how many days an entry of the [activity log](../use/activity.md) is deleted. 1 or more                                                                                        | `31`                                                                          |
| `DEFAULT_COUNTRY`                                             | The country of phone numbers without a country code, such as `NL`, for [duplicate rules](../use/duplicates.md#exact-or-fuzzy)                                                       | The one in **Settings**, **General**                                          |
| `TIME_ZONE`                                                   | The [time zone](../use/segments.md#time-zone), such as `Europe/Amsterdam`                                                                                                           | The one in **Settings**, **General**                                          |
| `SHOW_DOT`                                                    | Whether [Dot](../use/account.md#dot) is in the setup and in empty lists: `true` or `false`. With `false`, that is off for everyone                                                  | The one in **Settings**, **General**. Until then, it is `true`                |
| `FORM_WEBSITES`                                               | The [websites that may show your forms](../use/forms.md#allowed-websites), with a comma between them                                                                                | The ones in **Settings**, **Websites**, **Forms**                             |
| `ALLOWED_HOSTS`                                               | The only [hosts that campaigns and plugins may send data to](../use/campaigns.md#allowed-hosts), such as `shop.example.com, *.example.org, 10.0.0.0/24`                             | The ones in **Settings**, **Server**, **Network**. Until then, there are none |
| `IP_LIST`                                                     | Whether only [some IP addresses](ip-addresses.md) can open Vocator: `on` or `off`                                                                                                   | The one in **Settings**, **Server**, **Network**, or `off`                    |
| `IP_LIST_ADDRESSES`                                           | The IP addresses and ranges that can, such as `192.0.2.7, 198.51.100.0/24`                                                                                                          | The ones in **Settings**, **Server**, **Network**                             |
| `IP_ADDRESS_HEADER`                                           | The [header with the address of the visitor](ip-addresses.md#where-vocator-reads-the-address), or `connection`                                                                      | The one in **Settings**, **Server**, **Network**, or `X-Forwarded-For`        |
| `TRACKING`                                                    | Whether [website tracking](../use/website-tracking.md) is `on` or `off`                                                                                                             | The one in **Settings**, **Websites**, or `off`                               |
| `TRACKING_WEBSITES`                                           | The websites that may send views, with a comma between them                                                                                                                         | The ones in **Settings**, **Websites**. Until then, there are none            |
| `TRACKING_OWN_VIEWS`                                          | Those of them that [send every view themselves](../use/website-tracking.md#send-views-yourself)                                                                                     | The ones in **Settings**, **Websites**                                        |
| `TRACKING_MODE`                                               | What the script does [at first](../use/website-tracking.md#follow-visitors): `count`, `off` or `follow`                                                                             | The one in **Settings**, **Websites**, or `count`                             |
| `TRACKING_IGNORED_ADDRESSES`                                  | The IP addresses and ranges whose views do not count, such as `192.0.2.7, 198.51.100.0/24`                                                                                          | The ones in **Settings**, **Websites**                                        |
| `TRACKING_PER_ADDRESS`                                        | How many views count in a minute from one IP address, from 10 to 1,000,000. Write it without a comma                                                                                | The one in **Settings**, **Websites**, or `1200`                              |
| `TRACKING_PER_VISITOR`                                        | How many views count in a minute from one visitor whom Vocator follows, from 10 to 1,000,000                                                                                        | The one in **Settings**, **Websites**, or `120`                               |
| `TRACKING_VISIT_DAYS`                                         | After how many days `visit:clean-up` deletes [visits](../use/website-tracking.md#how-long-visits-stay), from 1 to 3650                                                              | The one in **Settings**, **Websites**, or `730`                               |
| `TRACKING_VISITOR_DAYS`                                       | After how many days without a visit it deletes anonymous contacts, from 1 to 3650                                                                                                   | The one in **Settings**, **Websites**, or `90`                                |
| `TRACKING_BOTTOM`                                             | Whether the script notices [scrolling to the bottom](../use/website-tracking.md#events): `on` or `off`                                                                              | The one in **Settings**, **Websites**, or `on`                                |
| `TRACKING_LINKS`                                              | Whether it notices clicks on links to other websites                                                                                                                                | The one in **Settings**, **Websites**, or `on`                                |
| `TRACKING_DOWNLOADS`                                          | Whether it notices downloads                                                                                                                                                        | The one in **Settings**, **Websites**, or `on`                                |
| `TRACKING_SEARCHES`                                           | Whether it notices searches on your websites                                                                                                                                        | The one in **Settings**, **Websites**, or `on`                                |
| `TRACKING_SEARCH_WORDS`                                       | Whether it stores what people search for                                                                                                                                            | The one in **Settings**, **Websites**, or `off`                               |
| `TRACKING_KEY`                                                | The key with which your website signs [who a customer is](../use/website-tracking.md#signed-in-customers), of 32 to 200 characters                                                  | The one in **Settings**, **Websites**. Until then, there is none              |
| `PAGES_URL`                                                   | An [address for landing pages](domain.md#an-address-for-landing-pages), on another domain than `PUBLIC_URL`                                                                         | The one in **Settings**, **Websites**. Until then, `PUBLIC_URL`               |
| `PAGES_TAG_MANAGER`                                           | The code of a [tag manager on landing pages](../use/website-tracking.md#a-tag-manager-on-landing-pages). It needs an address for landing pages                                      | The one in **Settings**, **Websites**. Until then, there is none              |
| `UNSUBSCRIBE_LINE`                                            | The [line to unsubscribe](../use/emails.md#the-link-to-unsubscribe), with the link as `{{email:unsubscribe_link\|Unsubscribe}}`                                                     | The one in **Settings**, **Email**, **Defaults**                              |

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

|                                                                                                           | After a new secret                                                 |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Passwords, passkeys and links in emails                                                                   | Keep working                                                       |
| Authenticator apps, backup codes, the saved password or key for email, and the secret values in campaigns | Keep working, if the old secret was still there at the first start |
| Everyone who is signed in                                                                                 | Signs in again                                                     |

Without the old secret, authenticator apps and backup codes stop working, and an administrator fills in
the settings for email again. An administrator can then reset the second step of others, and [a command on the server](commands.md#take-away-a-second-step)
does it for an administrator.

## Email

The easiest way is in Vocator itself, which [tests it when you save](../use/email.md). To set it on the
server instead, give a mail server and a sender:

```bash title=".env"
SMTP_URL='smtp://name:password@smtp.example.com:587'
MAIL_FROM='Vocator <vocator@example.com>'
```

Vocator only sends them over an encrypted connection. `smtps://`, often with port 465, is encrypted
from the start. With `smtp://`, often with port 587, the mail server has to switch to encryption
first. Only a mail server on the same computer can do without. For a Vocator in Docker, every mail
server is on another computer.

Nothing may come after the server and port, because settings there can switch off the encryption. Write
a `?`, `#` or `/` in the password as `%3F`, `%23` or `%2F`. If `SMTP_URL` or `MAIL_FROM` is not right,
Vocator does not start, and its log says why.

With only `MAIL_FROM`, you choose the mail service of that sender in **Settings**.

What is in `.env` becomes the first mail service and sender, and the default until you choose another one. There can be one
of each. You add [others](../use/email.md#senders) in Vocator.

### Amazon SES

To send with [Amazon SES](../use/email.md#amazon-ses) in the place of a mail server, take out
`SMTP_URL` and give all of these:

```bash title=".env"
SES_REGION='eu-central-1'
SES_ACCESS_KEY_ID='AKIA…'
SES_SECRET_ACCESS_KEY='the-secret-of-this-key'
MAIL_FROM='Vocator <vocator@example.com>'
```

### Mailjet

To send with [Mailjet](../use/email.md#mailjet), give all of these:

```bash title=".env"
MAILJET_API_KEY='the-api-key'
MAILJET_SECRET_KEY='the-secret-key'
MAIL_FROM='Vocator <vocator@example.com>'
```

With settings for two services, or only a part of one, Vocator does not start.

Vocator works without email too. Administrators then copy the links and pass them on
themselves.

## The database

Nothing outside Docker can reach the PostgreSQL in Docker. To look inside:

```bash
docker compose exec db psql -U vocator
```

When you run Vocator with your own Node.js, copy `.env.example` to `.env`, and fill in
`SECRET` and `DATABASE_URL`. Then make it ready and start it:

```bash
pnpm install
pnpm build
pnpm database:migrate
pnpm start
```

## Change the database password

The PostgreSQL in Docker only reads `DATABASE_PASSWORD` when it starts for the first time. To change it later:

1. Type the new password here:

   ```bash
   docker compose exec db psql -U vocator -c '\password'
   ```

2. Put the same password in `.env`.
3. Run `docker compose up --detach`.
