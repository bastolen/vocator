---
title: Contacts
description: Add columns, cards, tabs and actions to the contacts of Vocator.
sidebar:
  order: 6
---

A plugin can add parts to the pages of [contacts](../use/contacts.md). There are four places:

| Place | What it is |
| --- | --- |
| `contact.card` | A card on the page of a contact, under those of Vocator |
| `contact.tab` | A tab on that page, after **Overview** |
| `contact.action` | A choice in the menu with the three dots, which opens your dialog |
| `contacts.column` | A column in the list. People turn it on under **Columns** |

Vocator always comes first, and then plugins by their title. The parts of one plugin have the order of its
`package.json`. A plugin can add parts, but not remove or change those of Vocator.

## Add a part

List it under `parts` in `package.json`:

```json title="package.json"
"vocator": {
  "id": "hello",
  "title": "Hello",
  "parts": [
    {
      "place": "contact.card",
      "key": "greet",
      "title": "Greetings",
      "titles": { "nl": "Groeten" },
      "permission": "greet"
    }
  ]
}
```

| Setting | What it is for |
| --- | --- |
| `place` | One of the places above |
| `key` | The name in your code |
| `title` and `titles` | What people see, and in other languages |
| `permission` | Only people with this [permission](permissions.md) of your plugin see the part |

Then export what it shows from `screen.tsx`, by its key:

```tsx title="src/screen.tsx"
import type { Parts } from '@vocator/plugin-kit/screen'

export const parts: Parts = {
  greet: { Part: GreetCard },
  greetings: { load, Cell },
}
```

| Place | What you export |
| --- | --- |
| `contact.card`, `contact.tab` | `Part`, which gets `contact` and `reload` |
| `contact.action` | `Dialog`, which gets `onClose` too, and an `icon` if you like |
| `contacts.column` | `Cell`, which gets `contact` and `value`, and `load` if you need more than the contact itself |

`reload()` gets the contact again after your plugin changed it. `load` gets the ids of all contacts on the page at
once, and answers with an object that has a value for each id. So the list asks your server once, and not for every
row.

The [example plugin](https://github.com/bastolen/vocator/tree/main/examples/hello) has a card and a column. When
something in a part goes wrong, only that part shows a message.

## Contacts on the server

Your plugin can read `contacts`, `tags` and `contactTags` through `db`. Always use `reach`, because a role can be
limited to someone's own contacts:

```ts title="src/server.ts"
db.selectFrom('contacts')
  .select(['id', 'email'])
  .where(request.user.reach('contacts.view', 'contacts.ownerId'))
```

If you keep something about a contact in [a table of your own](tables.md), let it go away with the contact:

```sql
contact_id uuid primary key references contacts on delete cascade
```

When a contact does something themselves, such as placing an order, report it. Then their **Last activity** is
right, and they are first in the list:

```ts title="src/server.ts"
await vocator.contactWasActive(db, contactId, order.createdAt)
```

Without a date it is now. The date only goes forward, so you can also report things that happened earlier. Do not
use it for what a colleague does.

Do not write names or email addresses in the [activity log](activity.md) or in an address, because they stay
there after someone deletes the contact.

:::caution
A plugin is code that runs in Vocator itself. It can read and change all contacts, whatever its permissions say. Only
install plugins that you trust.
:::
