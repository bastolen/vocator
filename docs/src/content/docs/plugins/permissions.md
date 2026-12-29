---
title: Permissions
description: Let administrators decide who may use your plugin.
sidebar:
  order: 3
---

Vocator has one list of permissions, with its own and those of plugins. Add yours in the
`package.json` of your plugin. Administrators then turn them on or off for each
[role](../use/roles.md).

```json title="package.json"
"vocator": {
  "id": "hello",
  "title": "Hello",
  "permissions": [
    {
      "key": "greet",
      "title": "Say hello",
      "titles": { "nl": "Hallo zeggen" },
      "description": "Greet someone by name.",
      "descriptions": { "nl": "Iemand bij naam begroeten." }
    }
  ]
}
```

| Setting                          | What it is for                                                                      |
| -------------------------------- | ----------------------------------------------------------------------------------- |
| `key`                            | The name in the code. People do not see it                                          |
| `title` and `titles`             | The name on the screen, and in other languages                                      |
| `description` and `descriptions` | One short line on what someone can do with it                                       |
| `category`                       | The part of the screen it is in. Without it, the part with the title of your plugin |
| `owned`                          | For [items that belong to someone](#items-that-belong-to-someone)                   |
| `api`                            | `true` when [apps for the API](api.md) can have it too                              |

In the code, the id of your plugin comes first:

```ts title="src/server.ts"
router.post('/greetings', allow('hello.greet'), async (request, response) => { … })
```

So a plugin cannot replace a permission of Vocator or of another plugin. The id of a plugin cannot be
`contacts`, `campaigns`, `emails`, `patterns`, `forms`, `pages`, `themes`, `users`, `mail`, `plugins`, `apps` or `activity`, because Vocator uses those itself.

Every route starts with `allow`. For one that is for everyone who is signed in, use
`allow('signed-in')`.

## View, edit and delete

Use the keys `view`, `edit` and `delete` where you can. They have a title in every language of
Vocator, so you only write a description. Whoever gets `edit` or `delete` also gets `view`. Use `edit`
for making new items too.

## Categories

Set `category` to put a permission somewhere else:

- **In a part of Vocator**: `contacts`, `campaigns`, `emails`, `patterns`, `forms`, `pages`, `themes`, `users`, `mail`, `plugins` or `activity`. The title of your plugin is then behind
  the title of the permission.
- **In another part of your own**, which you add to `categories`:

```json title="package.json"
"categories": [
  { "id": "cards", "title": "Cards", "titles": { "nl": "Kaarten" } }
],
"permissions": [
  { "key": "cards.view", "description": "See all cards.", "category": "cards" }
]
```

If something in this list is not right, such as a permission without a description, Vocator says so
and does not install the plugin.

## Items that belong to someone

Add `"owned": true` to a permission about items that belong to someone. A role can then have it for
all items, for those of people with the same role, or only for someone's own. `reach` selects the
right ones:

```ts title="src/server.ts"
db.selectFrom('helloGreetings').selectAll().where(request.user.reach('hello.view', 'userId'));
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
