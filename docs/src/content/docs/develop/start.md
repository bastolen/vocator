---
title: Work on Vocator
description: Run Vocator from the code and check your changes.
sidebar:
  order: 1
---

You need [Node.js](https://nodejs.org) 26, [pnpm](https://pnpm.io) and Docker.

```bash
git clone https://github.com/bastolen/vocator.git
cd vocator
pnpm install
pnpm dev
```

Vocator is now at http://localhost:4100. The browser follows every change to the screens, and the
server starts again after every change to its code. The terminal shows each request and each mistake.

The database is new and empty, so the first screen asks you to make your own account. Or use a second
terminal:

| Command | What it does |
| --- | --- |
| `pnpm dev:examples` | Adds a few example people, roles and contacts to an empty database |
| `pnpm create:admin` | Makes an administrator |
| `pnpm dev:reset` | Deletes the database of this folder, so the next `pnpm dev` begins empty |

Emails go to an inbox on your own computer, at http://localhost:4103, unless you save another mail
server in **Settings**, under **Email**. To try that page, use `127.0.0.1` with port `4102`. The
database and the inbox have nothing to do with a Vocator that you really use.

## Your data

The files of the database are in `docker/database`, in the folder of the project. Git ignores
everything in `docker`, so a new `git clone` does not have your data, and `git clean -fdx` deletes it.

To continue on another computer:

1. Stop `pnpm dev`, and run `docker compose --file compose.dev.yaml down`.
2. Copy the whole folder of the project, with the hidden files.
3. On the other computer, run `pnpm install` and `pnpm dev`.

One of the hidden files is `.env`. When it has a `SECRET`, `pnpm dev` signs the login cookies with it and
encrypts authenticator apps and passwords for email in the database. Without the same `SECRET`,
Vocator cannot read those any more.

Never copy the folder while the database runs, because the copy can be broken. The databases
of your other worktrees are in the same place.

## Work on two things at once

Give each its own folder with `git worktree`. They all use the PostgreSQL and the inbox of the main
folder, but each has a database of its own. Choose its name and another port in the `.env` of the second
folder:

```bash
DEV_DATABASE=vocator_contacts
DEV_PORT=4110
```

`pnpm dev` then makes that database when it is not there yet, and opens Vocator at
http://localhost:4110. The server uses the port after it. The other commands use the same database, so
`pnpm dev:reset` leaves those of your other folders alone.

## Check your work

```bash
pnpm typecheck
pnpm test
```

The tests need the database of `pnpm dev`, and a browser for the components, which you download once:

```bash
pnpm --filter @vocator/ui-kit exec playwright install chromium
```

[CONTRIBUTING.md](https://github.com/bastolen/vocator/blob/main/CONTRIBUTING.md) explains how to get a
change merged.
