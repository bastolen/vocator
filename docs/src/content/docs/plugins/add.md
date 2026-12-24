---
title: Add a plugin
description: Install, update and remove plugins.
sidebar:
  order: 1
---

A plugin adds screens and features to Vocator. Add one on the server, and restart Vocator:

```bash
docker compose exec vocator vocator plugin:add <npm package or URL>
docker compose restart vocator
```

It is then in the menu, usually under **Plugins**, and in **Settings** under **Plugins**. Its permissions are under **Roles**.
Until you give them to a role, only administrators have them.

:::caution
A plugin can do everything Vocator can, with all your data. Only install plugins that you trust.
:::

## Remove a plugin

```bash
docker compose exec vocator vocator plugin:remove <package name>
docker compose restart vocator
```

The tables it made stay in the database, so its data is back when you add it again.

## A plugin that did not start

Vocator starts without it, and shows it under **Plugins** as **Did not start**. The log says why:

```bash
docker compose logs vocator
```
