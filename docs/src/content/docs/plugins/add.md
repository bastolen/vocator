---
title: Add a plugin
description: Install, update and remove plugins.
sidebar:
  order: 1
---

A plugin adds screens and features to Vocator. Add one on the server, update the tables, and
restart Vocator:

```bash
docker compose exec app vocator plugin:add <npm package or URL>
docker compose exec app vocator database:migrate
docker compose restart app
```

It is then in the menu, usually under **Plugins**, and in **Settings** under **Plugins**. Its permissions are under **Users and roles**, on the tab **Roles**.
Until you give them to a role, only administrators have them.

:::caution
A plugin can do everything Vocator can, with all your data. Only install plugins that you trust.
:::

## Remove a plugin

```bash
docker compose exec app vocator plugin:remove <package name>
docker compose restart app
```

The tables it made stay in the database, so its data is back when you add it again.

## A plugin that did not start

Vocator starts without it, and shows it under **Plugins** as **Did not start**, with the
reason. If its tables are not up to date, run `database:migrate` as above. The log says more:

```bash
docker compose logs app
```
