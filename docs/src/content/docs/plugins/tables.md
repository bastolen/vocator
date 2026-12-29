---
title: Tables
description: Keep data of your plugin in the database.
sidebar:
  order: 4
---

Vocator and plugins change the database in the same way: with a list of migrations. Each one runs
once, in order of their names, when Vocator starts.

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
- The tables stay when the plugin is removed.
