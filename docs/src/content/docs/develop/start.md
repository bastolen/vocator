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

The database is new and empty, so the first screen asks you to make your own account. Or run `pnpm dev:examples` in a
second terminal, to start with example people, roles and contacts. [All commands](#all-commands) are at the end of this
page.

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

Each folder has its own cookies, so being signed in at one does not sign you out at another.

## Developer tools

`pnpm dev` shows a small button with a wrench at the bottom left of every page. **Ctrl** + **.** opens it too,
also after you hide it. There you can:

- see the branch, the database and the address, and open the inbox
- sign in as any user with one click, without a password or a second step
- add as many example contacts, anonymous visitors, emails, patterns, forms, landing pages and campaigns as you want
- add example emails that contacts got, when there is a published email. This sends nothing
- add example contact fields in three groups, and fill them in for the example contacts

The tools only add, and never change or delete what someone made. When you made users yourself in this database,
they first ask whether you really want examples in it.

To add your own kind of example data, put a file in `server/src/dev-tools/tools`. The panel finds it by itself, and
shows it after the others. Give it an `order` for another place:

```ts
import { past, type Tool } from '../tool.ts';

export default {
  title: 'Notes',
  description: 'On existing contacts.',
  count: 100,
  async add(db, count) {
    // Insert `count` rows. For more than 1,000 this runs several times.
  },
} satisfies Tool;
```

Anyone who can open the tools can sign in as anyone. So they only answer on `localhost`, `vocator start` never
loads them, and they are not in the Docker image or in a build of the screens.

## Check your work

```bash
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
```

`pnpm lint:fix` and `pnpm format` repair most of what the second and third find. See
[code style](#code-style).

The tests need the database of `pnpm dev`, and a browser for the components, which you download once:

```bash
pnpm --filter @vocator/ui-kit exec playwright install chromium
```

[CONTRIBUTING.md](https://github.com/bastolen/vocator/blob/main/CONTRIBUTING.md) explains how to get a
change merged.

## Code style

[Prettier](https://prettier.io) formats all files. [ESLint](https://eslint.org) checks the code with
the rules of Airbnb, and [Stylelint](https://stylelint.io) checks the CSS. Their settings are in
`prettier.config.mjs`, `eslint.config.mjs` and `stylelint.config.mjs`.

`pnpm install` also sets up two Git hooks. Before a commit, one formats and lints the files in it, and
stops the commit when something is left that you have to repair yourself. The other checks that the
message follows [Conventional Commits](https://www.conventionalcommits.org).

A function with a lot of logic needs a JSDoc comment above it that says what it does. ESLint asks for
one from 10 paths through the function: each `if`, loop, `case`, `catch`, `? :`, `&&`, `||` and `??` adds
one. Smaller functions only need a comment when the code does not explain itself. The rule is in
`eslint.logic-comments.mjs`.

TypeScript cannot always know that a value is there. Check it, or use `sure()` for a value that is always
there: it stops with an error when it is missing after all. ESLint refuses `!` and `any`.

When a rule does not fit in one place, turn it off for that line and say why:

```ts
// eslint-disable-next-line react/no-array-index-key -- The same one can be there twice, and it has no state.
```

One commit only changed the format of all code. GitHub skips it when it shows who last changed a line. Let `git blame` do
the same:

```bash
git config blame.ignoreRevsFile .git-blame-ignore-revs
```

VS Code offers to install the extensions for all this when you open the project. It then formats a file
when you save it.

## All commands

Run these in the folder of the project.

| Command                                                                                                                                                 | What it does                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                                                                                                                              | Starts the database, the inbox and Vocator                                                                                                     |
| `pnpm dev:examples`                                                                                                                                     | Adds a few example people, roles and contacts to an empty database                                                                             |
| `pnpm dev:reset`                                                                                                                                        | **Deletes the database of this folder**, so the next `pnpm dev` begins empty                                                                   |
| `pnpm admin:create`                                                                                                                                     | Makes an administrator in the database of this folder                                                                                          |
| `pnpm email:send`                                                                                                                                       | Sends the [emails to contacts that wait](../install/commands.md#send-emails-that-wait), to the inbox of `pnpm dev`                             |
| `pnpm campaign:run`                                                                                                                                     | Does the [steps of campaigns](../install/commands.md#do-the-steps-of-campaigns) whose time has come                                            |
| `pnpm segment:update`                                                                                                                                   | Finds out who is in each [segment](../use/segments.md) in the database of this folder                                                          |
| `pnpm bulk-change:run`, `pnpm import:run`, `pnpm duplicate:find`, `pnpm api:app:notify`, `pnpm bounce:read`, `pnpm domain:check` and `pnpm cleanup:run` | Do the [work that waits](../install/commands.md#run-commands-on-a-schedule) in the database of this folder                                     |
| `pnpm typecheck`                                                                                                                                        | Checks the types                                                                                                                               |
| `pnpm lint`                                                                                                                                             | Checks the code and the CSS                                                                                                                    |
| `pnpm lint:fix`                                                                                                                                         | Checks them, and repairs what it can                                                                                                           |
| `pnpm format`                                                                                                                                           | Formats all files                                                                                                                              |
| `pnpm format:check`                                                                                                                                     | Checks that all files are formatted                                                                                                            |
| `pnpm test`                                                                                                                                             | Runs all tests                                                                                                                                 |
| `pnpm build`                                                                                                                                            | Builds the screens and the emails                                                                                                              |
| `pnpm run docs`                                                                                                                                         | Shows [this site](documentation.md) at http://localhost:4110                                                                                   |
| `pnpm docs:build`                                                                                                                                       | Builds this site, in `docs/dist`                                                                                                               |
| `pnpm storybook`                                                                                                                                        | Shows the [components](components.mdx) at http://localhost:6006                                                                                |
| `pnpm storybook:build`                                                                                                                                  | Builds Storybook, in `ui-kit/dist`                                                                                                             |
| `pnpm vocator`                                                                                                                                          | Runs the [commands of a server](../install/commands.md) without Docker, such as `pnpm vocator plugin:list`. Most need `DATABASE_URL` in `.env` |
