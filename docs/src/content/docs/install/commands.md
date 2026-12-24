---
title: Commands
description: What you can do in the terminal of the server.
sidebar:
  order: 5
---

Run these in the folder of Vocator, while it runs. `--help` after a command explains its options.

## Make an administrator

```bash
docker compose exec vocator vocator create:admin
```

It asks for an email address, a name and a password. Use it when no administrator can sign in any
more. Someone who already has an account becomes an administrator and gets the new password.

In a script, use `--link`. It prints a link to choose a password, which works once, for 48 hours:

```bash
docker compose exec -T vocator vocator create:admin --email you@example.com --name "Your Name" --link
```

## Take away a second step

```bash
docker compose exec vocator vocator reset:two-step --email you@example.com
```

For someone who lost their phone, passkeys and backup codes. It signs them out everywhere, and after
that their password is enough to sign in. An administrator then first adds a new
[second step](../use/security.md).

## Let every IP address in

```bash
docker compose exec vocator vocator allow:all-addresses
```

For when nobody on [the list of IP addresses](ip-addresses.md) can open Vocator any more. It switches the
list off and works within a few seconds, without a restart. People still have to sign in. The list
itself stays, so you can correct it and switch it on again.

## Update segments

```bash
docker compose exec vocator vocator segments:update
```

It finds out who fits the rules of each [segment](../use/segments.md) now, and says how many people joined and left.
Vocator does not do this by itself, so run it as often as you like. With cron, this does it every hour:

```bash
0 * * * * cd /path/to/vocator && docker compose exec -T vocator vocator segments:update
```

For one segment, add its name or ID: `segments:update "Active in the Netherlands"`. The segments that it has a rule
about are updated first.

When two updates run at the same time, the second one skips a segment that the first one is busy with. When the rule of
a plugin is not there, because the plugin is off, the people in that segment stay as they are and the command ends with
an error.

Rules such as **is today** follow the [time zone](../use/segments.md#time-zone) in the settings.

## Plugins

```bash
docker compose exec vocator vocator plugin add <npm package or URL>
docker compose exec vocator vocator plugin list
docker compose exec vocator vocator plugin remove <package name>
```

Restart Vocator after adding or removing one. See [Add a plugin](../plugins/add.md).
