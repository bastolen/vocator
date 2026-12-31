---
title: Dashboard
description: Add a part to the dashboard, or a line to what needs attention.
sidebar:
  order: 7
---

A plugin can add two things to the [dashboard](../use/dashboard.md): a part of its own, and lines under
**Needs attention**. The parts of Vocator are made in the same way. They come first, and then those of plugins, until
someone [arranges their dashboard](../use/dashboard.md#arrange-your-dashboard). A plugin cannot remove or change a part of
Vocator.

## Add a part

List it under `parts` in `package.json`, with the place `dashboard.part`:

```json title="package.json"
"vocator": {
  "id": "webshop",
  "title": "Webshop",
  "parts": [
    {
      "place": "dashboard.part",
      "key": "orders",
      "title": "Latest orders",
      "titles": { "nl": "Laatste bestellingen" },
      "description": "The last orders and what they cost.",
      "descriptions": { "nl": "De laatste bestellingen en wat ze kosten." },
      "permission": "view"
    }
  ]
}
```

Only people with this [permission](permissions.md) of your plugin see the part. The `description` is what someone reads
under **Add a part**, and it has to be there.

The part shows up by itself for everyone who did not arrange their dashboard. With `"default": false` people have to add
it themselves, which is better for a part that only some of them need. Vocator only runs `load` for a part that is on
someone's dashboard.

Then say on the server what is in it:

```ts title="src/server.ts"
addDashboardPart('orders', {
  load: ({ db, reach }) =>
    db
      .selectFrom('webshopOrders')
      .select(['id', 'number'])
      .where(reach('webshop.view', 'userId'))
      .orderBy('id', 'desc')
      .limit(5)
      .execute(),
});
```

And show it on the screen, by its key:

```tsx title="src/screen.tsx"
import type { Parts } from '@vocator/plugin-kit/screen';

export const parts: Parts = {
  orders: { Part: LatestOrders },
};

function LatestOrders({ data }: { data: { id: string; number: string }[] }) {
  return (
    <List>
      {data.map(({ id, number }) => (
        <ListItem key={id} title={number} to={`/plugins/webshop/orders/${id}`} />
      ))}
    </List>
  );
}
```

Vocator shows the title, how old the numbers are and the button to update them. It also shows that it is loading or
that something went wrong, so you only make what is in the part. Show at most five rows, and a line of text when there are
none.

## What load gets

| Part                              | What it does                                                        |
| --------------------------------- | ------------------------------------------------------------------- |
| `db`                              | The database. Only read from it. Everything stops after ten seconds |
| `reach('webshop.view', 'userId')` | Selects the rows that a permission covers                           |
| `may('webshop.view')`             | Whether the role has a permission                                   |
| `timeZone`                        | Decides when a day starts, such as `Europe/Amsterdam`               |

Vocator keeps the answer for five minutes, for everyone with the same rights. So `load` does not know who asks. When a
role can be limited to someone's own rows, use `reach` for that permission. If you do not, Vocator refuses the answer
instead of showing it to someone who may not see it.

You can only use the permission of the part itself. Name any other in `dependsOn`:

```ts title="src/server.ts"
addDashboardPart('orders', { dependsOn: ['contacts.view'], load });
```

The answer has to fit in JSON. Never put IP addresses or values of sensitive fields in it.

## Add to Needs attention

Use this for something that people have to do, and only while they have to do it:

```ts title="src/server.ts"
addAttention('unpaid', {
  permission: 'webshop.view',
  async load({ db }) {
    const { count } = await db
      .selectFrom('webshopOrders')
      .select((select) => select.fn.countAll<number>().as('count'))
      .where('paidAt', 'is', null)
      .executeTakeFirstOrThrow();
    if (!Number(count)) return [];
    return [
      {
        level: 'warning',
        icon: 'money',
        text: '{count} orders are not paid',
        texts: { nl: '{count} bestellingen zijn niet betaald' },
        values: { count: Number(count) },
        action: 'Open orders',
        actions: { nl: 'Bestellingen openen' },
        to: '/plugins/webshop/orders',
      },
    ];
  },
});
```

| Setting                | What it is for                                                                                                                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `level`                | `bad` when something does not work, `warning` when it soon will not, and `info` for the rest. The worst comes first                                                                                         |
| `icon`                 | `command`, `import`, `file`, `people`, `email`, `key`, `money`, `calendar`, `connection`, `campaign`, `segment`, `form`, `page`, `theme`, `field`, `role`, `plugin`, `folder`, `score`, `list` or `warning` |
| `text` and `texts`     | What is going on, in a few words, and in other languages                                                                                                                                                    |
| `detail` and `details` | One line that helps. It is not there on a phone                                                                                                                                                             |
| `values`               | What comes in the place of `{count}`: a text, a number, a moment as `{ at: date }`, or code as `{ code: 'text' }`                                                                                           |
| `action` and `actions` | The words on the button                                                                                                                                                                                     |
| `to`                   | The screen that it opens                                                                                                                                                                                    |

Put things of the same kind together in one line with a number, because there is room for five. The
[example plugin](https://github.com/bastolen/vocator/tree/main/examples/hello) has a part and a line.
