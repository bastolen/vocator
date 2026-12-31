---
title: Tables
description: Keep data of your plugin in the database.
sidebar:
  order: 4
---

Vocator and plugins change the database in the same way: with a list of migrations. Each one runs
once, in order of their names, with the command [`database:migrate`](../install/commands.md#update-the-tables).
With `pnpm dev` that happens by itself.

Until someone runs that command, your plugin does not start, and Vocator says why.

```ts title="src/server.ts"
await migrate({
  async '0001-greetings'(db) {
    await sql`
      create table hello_greetings (
        id uuid primary key default uuidv7(),
        name text not null,
        user_id uuid not null references users on delete cascade
      )`.execute(db);
  },
});
```

- Never change a migration that people already have. Add a new one instead.
- Start the names of your tables with the id of your plugin.
- People can restore what they deleted when you put it in the [bin](bin.md).
- The tables stay when the plugin is removed.
