---
title: Permissions
description: Let administrators decide who may use your plugin.
sidebar:
  order: 3
---

List the permissions of your plugin in its `package.json`. Administrators give them to
[roles](../use/roles.md).

```json title="package.json"
"vocator": {
  "id": "hello",
  "title": "Hello",
  "permissions": [
    { "key": "greet", "label": "Say hello", "labels": { "nl": "Hallo zeggen" } }
  ]
}
```

In the code, the id of your plugin comes first:

```ts title="src/server.ts"
router.post('/greetings', allow('hello.greet'), async (request, response) => { … })
```

Keys that end in `view`, `edit`, `delete` or `send` share one row under Roles, with a column for each.
Any other key gets a row of its own.

## Items that belong to someone

Add `"owned": true` to a permission about items that belong to someone. A role can then have it for
all items, for those of people with the same role, or only for someone's own. `reach` selects the
right ones:

```ts title="src/server.ts"
db.selectFrom('helloGreetings').selectAll().where(request.user.reach('hello.view', 'userId'))
```

Use `reach` for changing and deleting too, not only for lists.
