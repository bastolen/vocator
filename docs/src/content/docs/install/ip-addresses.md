---
title: IP addresses
description: Choose from which IP addresses people can open Vocator.
sidebar:
  order: 7
---

You can let only some IP addresses open Vocator, such as the one of your office. This is off until you
switch it on. Administrators find it in **Settings**, under **Server**, on the tab **Network**.

## Switch the list on

1. Look at the address that Vocator sees for you, at the top of the page. If it is not yours, first
   choose [where Vocator reads it](#where-vocator-reads-the-address).
2. Choose **Add yours**, and add the other addresses.
3. Choose **Edit** at **Only let in addresses on the list**, and switch it on.

Vocator does not save a change that would keep yourself out.

An entry is one address, or a range that begins with its first address:

| Entry               | What it lets in                              |
| ------------------- | -------------------------------------------- |
| `192.0.2.7`         | One address                                  |
| `192.0.2.0/24`      | The 256 addresses that begin with `192.0.2.` |
| `2001:db8:1:2::/64` | A whole network with IPv6                    |

Devices often change the second half of their IPv6 address, so use a range that ends in `/64` for
those. If your provider gives you another address now and then, the list does not suit you.

## What it covers

The list is for everything under `/auth`: the login, all screens and their data. Someone at another
address sees a page with their address, and that they can ask an administrator. This is also for people
who were signed in already, and for links in emails that go to these screens.

People also need an address on the list to [connect an app](../use/apps.md#connect-with-oauth). After that, the app works
from any address, unless an administrator chose addresses for that app.

Everything else stays open to everyone, such as `/api/health`, the script of
[website tracking](../use/website-tracking.md) and the pictures in emails, which inboxes
have to load. See
[the addresses that Vocator uses](domain.md#addresses-that-vocator-uses).

Everyone on the list still has to sign in. Changes to the list are in the
[activity log](../use/activity.md). Visitors who are refused are not, because anyone could fill the log
that way.

## Where Vocator reads the address

A web server in front of Vocator makes the connection to it, and passes on the address of the visitor
in a header. Choose **Edit** at **Read the address from**. It shows for each choice which address Vocator would see for you now.

| Choice                | When                                                                              |
| --------------------- | --------------------------------------------------------------------------------- |
| The connection itself | Nothing is in front of Vocator                                                    |
| `X-Forwarded-For`     | A web server such as Caddy is in front of it. This is the choice after installing |
| `CF-Connecting-IP`    | Cloudflare is in front of your web server                                         |
| Another header        | Your service uses another name                                                    |

The limits on signing in, the activity log and the list of devices use the same address.

:::caution
Visitors can send any header themselves. Only choose one that your web server or service always fills
in, so it replaces what the visitor sent or adds the real address at the end. Vocator uses the last
address in the header.

With a service such as Cloudflare, also make sure that your server refuses visitors who do not come
through it. Otherwise they can make up the header.
:::

Vocator only reads a header when the web server is on the same computer or in a private network. When
the header is missing, it uses the address of the connection. That is the one of your web server, so
never put that one on the list.

## In `.env`

You can also set this in [`.env`](settings.md), each line without the others:

```bash
IP_LIST=on
IP_LIST_ADDRESSES='192.0.2.7, 198.51.100.0/24'
IP_ADDRESS_HEADER=CF-Connecting-IP
```

What is there always wins, and is read-only in Vocator. Vocator cannot check whether you keep yourself out this way, so
put your own address on the list. For no header, use `connection`.

## When nobody can get in

[A command on the server](commands.md#let-every-ip-address-in) switches the list off. When `IP_LIST` is `on` in `.env`, take that line out and start Vocator
again.

Vocator remembers the list for 2 seconds. When you run more than one copy of it, a change works in the
others after that time. Without its database, Vocator lets nobody in.
