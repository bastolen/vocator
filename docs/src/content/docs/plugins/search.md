---
title: Find anything
description: Let people find what is in your plugin from the search for all of Vocator.
sidebar:
  order: 7
---

[Find anything](../use/find-anything.md) searches all of Vocator from one window. Your plugin can add a group of results,
such as orders, and lines to start something new. The screens in your [menu](make.md#the-menu) and your
[settings](settings.md) are in there already.

## Add a group

```ts title="src/server.ts"
addSearchGroup('orders', {
  title: 'Orders',
  titles: { nl: 'Bestellingen' },
  icon: 'money',
  permission: 'webshop.view',
  list: {
    text: 'All orders with “{typed}”',
    texts: { nl: 'Alle bestellingen met “{typed}”' },
    to: '/plugins/webshop/orders#search={typed}',
  },
  async find({ db, matches, reach }) {
    const orders = await db
      .selectFrom('webshopOrders')
      .select(['id', 'number', 'customer'])
      .where(matches('webshopOrders.number', 'webshopOrders.customer'))
      .where(reach('webshop.view', 'webshopOrders.userId'))
      .limit(200)
      .execute();
    return orders.map(({ id, number, customer }) => ({
      title: `Order ${number}`,
      titles: { nl: `Bestelling ${number}` },
      detail: customer,
      to: `/plugins/webshop/orders/${id}`,
      exact: [number],
    }));
  },
});
```

| Setting              | What it is for                                                                                                          |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `title` and `titles` | The name of the group, and in other languages                                                                           |
| `icon`               | One of the icons for [Needs attention](dashboard.md#add-to-needs-attention)                                             |
| `permission`         | Only people with this permission get the group. Others do not see that it exists                                        |
| `reach`              | `false` when the permission is [`owned`](permissions.md#items-that-belong-to-someone), but the results belong to nobody |
| `list`               | The line below the results that opens your whole list. It is there when more than five were found                       |
| `find`               | Gives at most 200 results. Vocator puts the best ones on top, and shows five                                            |

A result has a `title`, and the screen that it opens in `to`. `detail` is the second line. `exact` has what finds only this
result, such as its number, which then comes first.

`find` gets these:

| Part                | What it is                                                                             |
| ------------------- | -------------------------------------------------------------------------------------- |
| `matches(…columns)` | The condition for your query: every word is in one of these columns                    |
| `hasWords(…texts)`  | The same for what is not in the database                                               |
| `typed` and `words` | What someone typed, and the words in it without capitals and accents                   |
| `db`                | The database, only to read                                                             |
| `may` and `reach`   | What this person may see, as in a [route](permissions.md#items-that-belong-to-someone) |

Leave out what people deleted, also when they can still [restore](bin.md) it.

`find` runs while someone types, so keep it quick. After one second, or with an error, the window says that your group could
not be searched, and shows the rest. For a table with many rows, add an index:

```ts title="src/server.ts"
await sql`create index on webshop_orders using gin (search_text(customer) gin_trgm_ops)`.execute(
  db,
);
```

:::caution
Never write down what people search for, also not in a log.
:::

## Start something new

With `"quickActions"` in `package.json` you add lines to **Do something**:

```json title="package.json"
"vocator": {
  "id": "webshop",
  "quickActions": [
    { "key": "order", "title": "New order", "titles": { "nl": "Nieuwe bestelling" }, "path": "orders/new", "permission": "edit" }
  ]
}
```

`path` is the part of your screen that opens, and `permission` one of your own. Without it, everyone sees the line.

The [example plugin](https://github.com/bastolen/vocator/tree/main/examples/hello) has a group and a line.
