---
title: Commands
description: What you can do in the terminal of the server.
sidebar:
  order: 5
---

Run these in the folder of Vocator, while it runs. Put `docker compose exec vocator` in front of each command, as in
the examples below.

| Command | What it does | When |
| --- | --- | --- |
| [`vocator start`](#start-vocator) | Starts Vocator | Never by hand with Docker |
| [`vocator admin:create`](#make-an-administrator) | Makes an administrator | When no administrator can sign in |
| [`vocator user:two-step:reset`](#take-away-a-second-step) | Takes away the second step of someone | When someone lost their phone, passkeys and backup codes |
| [`vocator ip-list:disable`](#let-every-ip-address-in) | Switches the list of IP addresses off | When nobody can open Vocator |
| [`vocator segment:update`](#update-segments) | Finds out who is in each segment | On a schedule, for example every hour |
| [`vocator import:run`](#import-large-files) | Checks and imports large files | On a schedule, for example every minute |
| [`vocator plugin:add`, `plugin:list` and `plugin:remove`](#plugins) | Installs, shows and removes plugins | When you want another plugin |

`--help` after a command explains it. To work on Vocator itself, there are
[other commands](../develop/start.md#all-commands).

## Start Vocator

`vocator start` runs Vocator until you stop it: the server that shows the screens and does the work behind them. Docker
does this each time Vocator starts, so you never need it there.

First it makes everything ready. It brings the tables in the database up to date, so an update needs nothing else, and
loads the plugins. It deletes sign-ins and entries of the [activity log](../use/activity.md) that are too old, and goes
on with changes to many contacts that were interrupted.

## Make an administrator

```bash
docker compose exec vocator vocator admin:create
```

It asks for an email address, a name and a password. Use it when no administrator can sign in any
more. Someone who already has an account becomes an administrator and gets the new password.

In a script, use `--link`. It prints a link to choose a password, which works once, for 48 hours:

```bash
docker compose exec -T vocator vocator admin:create --email you@example.com --name "Your Name" --link
```

## Take away a second step

```bash
docker compose exec vocator vocator user:two-step:reset --email you@example.com
```

For someone who lost their phone, passkeys and backup codes. It signs them out everywhere, and after
that their password is enough to sign in. An administrator then first adds a new
[second step](../use/security.md).

## Let every IP address in

```bash
docker compose exec vocator vocator ip-list:disable
```

For when nobody on [the list of IP addresses](ip-addresses.md) can open Vocator any more. It switches the
list off and works within a few seconds, without a restart. People still have to sign in. The list
itself stays, so you can correct it and switch it on again.

## Update segments

```bash
docker compose exec vocator vocator segment:update
```

It finds out who fits the rules of each [segment](../use/segments.md) now, and says how many people joined and left.
Vocator does not do this by itself, so run it as often as you like. With cron, this does it every hour:

```bash
0 * * * * cd /path/to/vocator && docker compose exec -T vocator vocator segment:update
```

For one segment, add its name or ID: `segment:update "Active in the Netherlands"`. The segments that it has a rule
about are updated first.

When two updates run at the same time, the second one skips a segment that the first one is busy with. When the rule of
a plugin is not there, because the plugin is off, the people in that segment stay as they are and the command ends with
an error.

Rules such as **is today** follow the [time zone](../use/segments.md#time-zone) in the settings.

## Import large files

```bash
docker compose exec vocator vocator import:run
```

It checks and [imports](../use/import.md#large-files) files with more than 500 rows, and sends an email to who started an
import when it is done. Vocator does this right away with at most 500 rows. With cron, this looks every minute if there
is something to import:

```bash
* * * * * cd /path/to/vocator && docker compose exec -T vocator vocator import:run > /dev/null
```

It saves 300 rows at a time, and all imports take turns. It runs once at a time: a second one that starts in the meantime
says so and stops, also on another server with the same database. After an interruption, the next one goes on after the
last rows that were saved, and never does a row twice. It ends with exit code 1 when an import stopped by itself.

## Plugins

```bash
docker compose exec vocator vocator plugin:add <npm package or URL>
docker compose exec vocator vocator plugin:list
docker compose exec vocator vocator plugin:remove <package name>
```

Restart Vocator after adding or removing one. See [Add a plugin](../plugins/add.md).
