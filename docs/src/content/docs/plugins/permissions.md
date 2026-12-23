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

Every route starts with `allow`. For one that is for everyone who is signed in, use
`allow('signed-in')`.

Keys that end in `view`, `edit`, `delete` or `send` share one row under Roles, with a column for each.
Any other key gets a row of its own.

## Items that belong to someone

Add `"owned": true` to a permission about items that belong to someone. A role can then have it for
all items, for those of people with the same role, or only for someone's own. `reach` selects the
right ones:

```ts title="src/server.ts"
db.selectFrom('helloGreetings').selectAll().where(request.user.reach('hello.view', 'userId'))
```

Use `reach` for changing and deleting too, not only for lists. If a route with such a permission
answers without `reach` in a query, Vocator sends an error instead, and its log says which route it
is. Some answers have no items of others in them, such as after making a new one:

```ts title="src/server.ts"
router.post('/items', allow('hello.edit', { reach: false }), async (request, response) => { … })
```

:::caution
This helps you to notice a mistake. It does not see whether every query uses `reach`, or whether you
gave it the right column. What a route changed before the error stays changed.
:::
