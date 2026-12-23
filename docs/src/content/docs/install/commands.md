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

## Plugins

```bash
docker compose exec vocator vocator plugin add <npm package or URL>
docker compose exec vocator vocator plugin list
docker compose exec vocator vocator plugin remove <package name>
```

Restart Vocator after adding or removing one. See [Add a plugin](../plugins/add.md).
