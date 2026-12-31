---
title: Contacts
description: Add columns, cards, tabs, actions, events and fields to the contacts of Vocator, and save contacts.
sidebar:
  order: 6
---

A plugin can add parts to the pages of [contacts](../use/contacts.md). There are five places:

| Place             | What it is                                                                 |
| ----------------- | -------------------------------------------------------------------------- |
| `contact.card`    | A card on the page of a contact, under those of Vocator                    |
| `contact.tab`     | A tab on that page, after **Overview**                                     |
| `contact.action`  | A choice in the menu with the three dots, which opens your dialog          |
| `planned.action`  | A choice in the menu of [your own planned line](#more-choices-in-the-menu) |
| `contacts.column` | A column in the list. People turn it on under **Columns**                  |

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

| Setting              | What it is for                                                                 |
| -------------------- | ------------------------------------------------------------------------------ |
| `place`              | One of the places above                                                        |
| `key`                | The name in your code                                                          |
| `title` and `titles` | What people see, and in other languages                                        |
| `permission`         | Only people with this [permission](permissions.md) of your plugin see the part |

Then export what it shows from `screen.tsx`, by its key:

```tsx title="src/screen.tsx"
import type { Parts } from '@vocator/plugin-kit/screen';

export const parts: Parts = {
  greet: { Part: GreetCard },
  greetings: { load, Cell },
};
```

| Place                         | What you export                                                                               |
| ----------------------------- | --------------------------------------------------------------------------------------------- |
| `contact.card`, `contact.tab` | `Part`, which gets `contact` and `reload`                                                     |
| `contact.action`              | `Dialog`, which gets `onClose` too, and an `icon` if you like                                 |
| `planned.action`              | `Dialog`, which gets `item` and `onClose` too, and an `icon` and `danger` if you like         |
| `contacts.column`             | `Cell`, which gets `contact` and `value`, and `load` if you need more than the contact itself |

`reload()` gets the contact again after your plugin changed it. `load` gets the ids of all contacts on the page at
once, and answers with an object that has a value for each id. So the list asks your server once, and not for every
row.

The [example plugin](https://github.com/bastolen/vocator/tree/main/examples/hello) has a card and a column. When
something in a part goes wrong, only that part shows a message.

The `contact` that a part gets has the values of [contact fields](../use/contact-fields.md) in `contact.fields`, by
the name of the field. Sensitive fields are never in it.

## Add to the timeline

People look at the timeline to see what happened with a contact, and what caused it. So when your plugin changes a contact, or
something happens to one, always add it. Who did it or what caused it has a place of its own there: the colleague, or else
the name of your plugin. When that does not say enough, give the cause in a few words in `why`, such as
`Campaign Spring`.

Describe what can happen with a contact in `package.json`:

```json title="package.json"
"vocator": {
  "id": "webshop",
  "title": "Webshop",
  "contactEvents": [
    { "key": "ordered", "title": "Ordered {what}", "titles": { "nl": "Heeft {what} besteld" } }
  ]
}
```

In the title, `{what}` becomes what you give. Leave out who did it, because that is next to the title. A title can still
have `{who}`, which becomes the name of the colleague or of your plugin. Then call `addContactEvent` in
the same transaction as the change, so both are saved or neither is:

```ts title="src/server.ts"
await db.transaction().execute(async (transaction) => {
  await transaction.insertInto('webshopOrders').values(order).execute();
  await addContactEvent(transaction, {
    contactId,
    kind: 'ordered',
    what: order.number,
    detail: 'Two mugs and a bowl',
    why: 'Campaign Spring',
    at: order.createdAt,
  });
});
```

| Setting  | What it is for                                                                             |
| -------- | ------------------------------------------------------------------------------------------ |
| `kind`   | The key in `package.json`                                                                  |
| `userId` | The colleague who did it, such as `request.user.id`. Leave it out for what the contact did |
| `what`   | Comes in the place of `{what}`                                                             |
| `detail` | The text under the title                                                                   |
| `why`    | What caused it, in a few words                                                             |
| `at`     | When it was. Without it, it is now                                                         |

Everyone who can see the contact can read the event. The timeline goes away with the contact. When the contact did it
themselves, [report the activity](#contacts-on-the-server) too.

## Add to what is planned

The page of a contact shows [what is going to happen](../use/contacts.md#what-is-planned) with this person. When your plugin
knows something like that, such as a delivery or a reminder, add it to the same list:

```ts title="src/server.ts"
addPlanned('deliveries', {
  permission: 'webshop.view',
  load: async ({ db, contactId, reach }) => {
    const orders = await db
      .selectFrom('webshopOrders')
      .select(['id', 'number', 'deliveryAt'])
      .where('contactId', '=', contactId)
      .where('deliveryAt', '>', new Date())
      .where(reach('webshop.view', 'userId'))
      .execute();
    return orders.map(({ id, number, deliveryAt }) => ({
      icon: 'calendar',
      title: `Order ${number}`,
      titles: { nl: `Bestelling ${number}` },
      detail: 'Delivery · Webshop',
      details: { nl: 'Bezorging · Webshop' },
      at: deliveryAt,
      action: 'Go to order',
      actions: { nl: 'Naar de bestelling' },
      to: `/plugins/webshop/orders/${id}`,
    }));
  },
});
```

| Setting                | What it is for                                                                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------- |
| `icon`                 | One of the [icons for Needs attention](dashboard.md#add-to-needs-attention)                        |
| `title` and `titles`   | What it is, and in other languages                                                                 |
| `detail` and `details` | What kind of thing it is, and where it is from                                                     |
| `at`                   | When you expect it. Leave it out when nobody knows                                                 |
| `paused`               | `true` when nothing happens until someone continues it. The list then says **Paused**, and no time |
| `action` and `actions` | The choice in the menu of the line. It does the same as a click on the line                        |
| `to`                   | The screen of Vocator or of your plugin that it opens                                              |
| `choices` and `item`   | [More choices in the menu](#more-choices-in-the-menu)                                              |

Vocator puts your lines between its own, with the soonest first. Of each `addPlanned`, the first 20 are there. Only give what
still has to happen: what is done goes in the [timeline](#add-to-the-timeline).

`load` runs each time that someone opens the page of a contact, and only for people who may see that contact. With `permission`,
they need that [permission](permissions.md) of your plugin too. When it is `owned`, select the rows with `reach`, or say
`reach: false` when they belong to nobody. Do not show the value of a sensitive field.

When something goes wrong, or after five seconds, the list is there without your lines, and the log of the server says why. The
[API](../api/campaigns.md#see-what-is-planned-for-a-contact) does not give the lines of plugins.

### More choices in the menu

The menu of your line can have more choices, such as cancelling an order. Each opens a dialog of yours. List it under
[`parts`](#add-a-part), with the place `planned.action`:

```json title="package.json"
{
  "place": "planned.action",
  "key": "cancel",
  "title": "Cancel order",
  "titles": { "nl": "Bestelling annuleren" },
  "permission": "edit"
}
```

Then name it in the lines that have it, and say which line it is with `item`:

```ts title="src/server.ts"
choices: ['cancel'],
item: id,
```

Export the dialog from `screen.tsx`. Call `reload()` after a change, so the list and the timeline are up to date:

```tsx title="src/screen.tsx"
export const parts: Parts = {
  cancel: { icon: ProhibitIcon, danger: true, Dialog: CancelOrder },
};

function CancelOrder({
  item,
  reload,
  onClose,
}: ContactPartProps & { item?: string; onClose(): void }) {
  async function cancel() {
    await api(`/plugins/webshop/orders/${item}`, { method: 'DELETE' });
    reload();
    onClose();
  }
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={cancel}
      title="Cancel this order?"
      actions={<Button kind="danger">Cancel order</Button>}
    />
  );
}
```

`danger` gives the choice the color for something that takes something away. Whoever does not have the permission does not see
the choice, but check it in your route too. The menus of campaigns and broadcasts stay as they are.

## Add a field

```ts title="src/server.ts"
await vocator.addContactField({
  name: 'webshop_last_order',
  title: 'Last order',
  type: 'date',
  group: 'Webshop',
});
```

The name has to start with the id of your plugin, with `_` in the place of `-`. People see which plugin the field is
from.

`group` is the name of a [group](../use/contact-fields.md#groups). Vocator adds the group when it is not there yet.
Without it, the field goes to the first group.

Vocator adds the field the first time that your plugin starts. After that it belongs to the people who use it: they
can change or delete it, and your plugin does not bring it back. The field and its values stay when someone removes
your plugin.

The values are in `contacts.fields`. To set one, keep the others:

```ts title="src/server.ts"
await db
  .updateTable('contacts')
  .set({ fields: sql`fields || ${JSON.stringify({ webshop_last_order: '2027-01-14' })}::jsonb` })
  .where('id', '=', contactId)
  .execute();
```

A choice has the value of the option and not the label. Several choices are a list of values. Do not use fields that
are sensitive: `contactFields` has a column `sensitive` for that.

## Save a contact

When your plugin gets people from another system, give them to `saveContact`. It looks for the contact with the
[duplicate rules](../use/duplicates.md), and adds one when there is none:

```ts title="src/server.ts"
const { status, id, possibleDuplicates, problem } = await db.transaction().execute((transaction) =>
  saveContact(transaction, {
    externalId: 'C-1042',
    email: 'sanne@example.com',
    firstName: 'Sanne',
    fields: { city: 'Utrecht' },
    addTags: ['Webshop'],
  }),
);
```

What you leave out stays as it is, and `null` or an empty text empties a field. A contact needs an email address or an
external ID, but to change one, a unique field is enough.

| Answer                | What it means                                                           |
| --------------------- | ----------------------------------------------------------------------- |
| `status`              | `added`, `updated` or `refused`                                         |
| `id`                  | The contact                                                             |
| `possibleDuplicates`  | Ids of contacts that may be the same person. People see them in Vocator |
| `problem` and `field` | Why it was refused, such as `field-value`, and the field it is about    |

Nothing is saved when it is refused. With `external-id-shared`, an import gave several contacts this external ID, and
someone has to merge them first.

Keep the transaction short, because others who save a contact wait for it.

## Change scores

Give a contact points for what happens in your plugin, such as an order or a donation. `changeScores` works with the API names of the
[scores](../use/scores.md):

```ts title="src/server.ts"
await db.transaction().execute(async (transaction) => {
  await saveDonation(transaction, donation);
  const scores = await changeScores(transaction, contactId, {
    add: { donor: 25 },
    reason: 'Donation 7001',
  });
  // { donor: 77, engagement: 10 }
});
```

- `add` adds points, or takes them away with a number below zero. Several changes at the same moment all count.
- `set` gives a score a new number. What you leave out stays.
- The timeline says it with the title of your plugin and the `reason`.
- Give it the transaction of what gave the points, so there is never one without the other.

People can make and delete scores, and `changeScores` fails with `no-score` for one that is not there. `readScores` gives the ones
that there are, such as for a choice in [your settings](settings.md):

```ts title="src/server.ts"
const scores = await readScores(db);
// [{ name: 'donor', title: 'Donor' }, …]
```

An [anonymous contact](../use/contacts.md#anonymous-contacts) has no scores, so that fails with `contact-anonymous`. Look at `known` in
`contacts` first. For someone who is [left out of scores](../use/scores.md#leave-someone-out-of-scores) nothing happens, and the
answer is `{}`.

To let people choose the points and how often they count, add [a kind of rule](score-rules.md) instead.

The example plugin `hello` gives a point for each greeting from the page of a contact.

## Add a way to compare

People choose in a duplicate rule how to compare a field. Your plugin can add a way, for fields of the type `text`,
`email`, `phone` or `url`:

```json title="package.json"
"vocator": {
  "id": "hello",
  "title": "Hello",
  "comparisons": [
    { "key": "words", "title": "words in any order", "types": ["text"] }
  ]
}
```

```ts title="src/server.ts"
const inOrder = (text: string) => text.toLowerCase().split(/\s+/).toSorted().join(' ');

addComparison('words', {
  keys: (text) => [inOrder(text)],
  same: (one, other) => inOrder(one) === inOrder(other),
});
```

Vocator does not compare every contact with every other one. `keys` gives one or more keys for a value, and only
contacts with a key in common are compared with `same`. Give at most about twenty keys.

Without your plugin, a rule that uses it stops working until the plugin is back. Values of sensitive fields never go
to a plugin.

## Add an import source

People can [import contacts](../use/import.md) from a file. Your plugin can add another source, such as the customers
of a webshop. It becomes a button next to the file:

```json title="package.json"
"vocator": {
  "id": "shop",
  "title": "Shop",
  "permissions": [{ "key": "view", "label": "See customers" }],
  "importSources": [
    { "key": "customers", "title": "Customers", "titles": { "nl": "Klanten" }, "permission": "view" }
  ]
}
```

```ts title="src/server.ts"
addImportSource('customers', {
  read: async () => {
    const customers = await readCustomers();
    return {
      columns: ['Email', 'First name', 'City'],
      rows: customers.map(({ email, firstName, city }) => [email, firstName, city]),
    };
  },
});
```

After that it works like a file: people match the columns, check and import. A column with the title or the name of a
field is matched by itself. With `name` in the answer, the import gets another name than the title of the source.
`read` also gets the `user` who asks. The rows can be an async
generator, so a source with very many people does not have to be in memory. When it takes longer than a few seconds, the
rows keep coming in while people see how many there are.

With `permission`, only people with that permission of your plugin can use the source. They also need the permission to
edit contacts.

To keep contacts up to date without anyone doing something, use [`saveContact`](#save-a-contact) instead.

## Add a type of field

People choose from types such as a text or a date when they add a field. Your plugin can add more types, such as
stars. Each one builds on a type of Vocator, its `base`:

```json title="package.json"
"vocator": {
  "id": "hello",
  "title": "Hello",
  "fieldTypes": [
    { "key": "stars", "title": "Stars", "titles": { "nl": "Sterren" }, "base": "number" }
  ]
}
```

The base decides how Vocator keeps the value. It is `text`, `long-text`, `number`, `date`, `date-time`, `yes-no`,
`choice`, `choices`, `email`, `phone` or `url`. Without your plugin, the field looks and works like its base, so
nobody loses a value.

Export how it looks from `screen.tsx`. What you leave out looks like the base:

```tsx title="src/screen.tsx"
import type { FieldTypes } from '@vocator/plugin-kit/screen';

export const fieldTypes: FieldTypes = {
  stars: { Value: Stars, Input: StarsField },
};
```

`Value` gets the `value`. `Input` gets `name`, `label`, `hint`, `error`, `required`, `value` and `onChange`, which you
can give to a field of the UI kit. An empty field is `null`.

Vocator checks that a value fits the base. Check the rest on the server, where you can also change the value before
Vocator saves it:

```ts title="src/server.ts"
checkFieldType('stars', (stars: number) => {
  if (stars > 5) throw new Error('Choose one to five stars.');
  return stars;
});
```

To add a field with your own type, give `addContactField` the base as `type`, and the key as `fieldType`.

When a field is sensitive, your plugin does not get its values. It then looks like its base, and `checkFieldType`
does not check it.

## Add a rule for segments

People choose what the rules of a [segment](../use/segments.md) are about. Your plugin can add something to that list,
such as the number of orders:

```json title="package.json"
"vocator": {
  "id": "webshop",
  "title": "Webshop",
  "rules": [
    { "key": "orders", "title": "Orders", "titles": { "nl": "Bestellingen" }, "type": "number" }
  ]
}
```

The `type` is one of those of a field: `text`, `long-text`, `number`, `date`, `date-time`, `yes-no`, `choice`, `email`,
`phone` or `url`. Vocator knows what people can choose for each type, such as **is more than**. A `choice` also needs
`options`, each with a `value` and a `label`.

Then say in SQL what the value is for one contact:

```ts title="src/server.ts"
import { sql } from 'kysely';

addContactRule(
  'orders',
  (contact) => sql`(select count(*) from webshop_orders where contact_id = ${contact})`,
);
```

It runs for every contact, so put an index on the column that it looks in. No value (`null`) counts as not filled in.

People can choose the same rules for [who leaves a campaign early](../use/campaigns.md#who-leaves-early), and for the paths of a
campaign.

While your plugin is off, nobody joins or leaves the segments that use its rules.

### Count what people do

A rule can also be about something that people do, such as buying a product. It works like the rules about
[emails](../use/segments.md#emails): people choose which ones count, how often it happened and in which period. Use the
type `event`, and put what people can choose under `details`:

```json title="package.json"
"vocator": {
  "id": "webshop",
  "title": "Webshop",
  "permissions": [
    { "key": "orders", "title": "See orders", "description": "See what people bought." }
  ],
  "rules": [
    {
      "key": "bought",
      "title": "Bought a product",
      "titles": { "nl": "Kocht een product" },
      "type": "event",
      "permission": "orders",
      "details": [{ "key": "product", "title": "Product", "titles": { "nl": "Product" } }]
    }
  ]
}
```

Then say where to find who did it and when, and what people can choose:

```ts title="src/server.ts"
import { sql } from 'kysely';

addContactEventRule('bought', {
  find: ({ product }) => sql`
    select contact_id, bought_at as at from webshop_orders
    where ${product ? sql`product_id = any(${product}::uuid[])` : sql`true`}`,
  options: async (db) => ({
    product: await db
      .selectFrom('webshopProducts')
      .select(['id as value', 'name as label'])
      .execute(),
  }),
});
```

- `find` gives one line for each time that it happened, with the `contact_id` and with `at`, a `timestamptz`. Vocator
  does the counting, and looks at the period.
- It gets the values that someone chose for each detail, always as a list. Without a choice there is nothing, and
  everything counts. One of the values is enough.
- `options` gives what people can choose now, as a `value` and a `label`. Leave out `details` and `options` when there is
  nothing to choose.
- With `permission`, only people with that permission of your plugin can make such a rule. Others see that a segment has a
  rule about it, but not what it chose. Without it, everyone who can change segments can.

Now someone can make a segment of everyone who bought the product Ceramics set at least 2 times in the last 365 days.
Put an index on `contact_id`, and one on what people can choose. The plugin Hello in `examples/hello` has such a rule too:
**Was greeted**.

## Add an action for many contacts

People can [change many contacts at once](../use/contacts.md#change-many-contacts-at-once) in the list. Your plugin can
add something to do there, under **More**:

```json title="package.json"
"vocator": {
  "id": "webshop",
  "title": "Webshop",
  "permissions": [
    { "key": "gift", "title": "Give a gift card", "description": "Give contacts a gift card." }
  ],
  "contactActions": [
    {
      "key": "gift",
      "title": "Give a gift card",
      "titles": { "nl": "Cadeaubon geven" },
      "permission": "gift"
    }
  ]
}
```

With `permission`, only people with that permission of your plugin can do it. Without it, everyone who sees contacts
can. Then say what it does:

```ts title="src/server.ts"
addContactAction('gift', async (db, { contactIds, userId }) => {
  await db
    .insertInto('webshopGifts')
    .values(contactIds.map((contactId) => ({ contactId })))
    .execute();
  for (const contactId of contactIds) {
    await addContactEvent(db, { contactId, kind: 'gift', userId });
  }
});
```

- Vocator first asks if someone is sure, and says for how many contacts it is.
- You get at most 500 contacts at a time. With more, Vocator calls your function again for the next ones, and shows how
  far it is.
- With more than 500 contacts, your function runs in the command
  [`bulk-change:run`](../install/commands.md#change-many-contacts), so not in the server that shows the app. Keep nothing in
  memory between two calls.
- They are only contacts that this person can see. When you change something of the contact itself, leave out
  the ones that they cannot change.
- Use the `db` that you get. When your function throws an error, everything of that part is undone and the change
  stops.
- Add an event to the [timeline](#add-to-the-timeline) of every contact that is different after it.

## Add an export format

People [export contacts](../use/export.md) to a CSV file. Your plugin can add another kind of file:

```json title="package.json"
"vocator": {
  "id": "files",
  "title": "Files",
  "exportFormats": [{ "key": "json", "title": "JSON", "extension": "json" }]
}
```

The name of the file ends with `extension`. With `permission`, only people with that permission of your plugin can choose
it. They always need **Export** for contacts too. Then make the file:

```ts title="src/server.ts"
addExportFormat('json', async function* ({ columns, rows }) {
  let before = '[';
  for await (const row of rows) {
    const contact = Object.fromEntries(columns.map(({ title }, index) => [title, row[index]]));
    yield before + JSON.stringify(contact);
    before = ',\n';
  }
  yield before === '[' ? '[]' : ']';
});
```

- `columns` has what someone chose. Each has an `id`, such as `email` or `field:city`, a `title` in their language, and
  the `type` of the field.
- Each row is one contact, with the values in the order of the columns. What is empty is `null`, several options are a
  list, and a moment is written as `2026-12-31T19:00:00Z`.
- Give each part with `yield` as soon as you have it. The browser gets it at once, so a large file needs little memory.
- Values of sensitive fields never go to a plugin.
- When your function throws an error, the download stops and nobody gets half a file.

Vocator asks for the password, and writes in the timelines and the activity log who exported the contacts.

## Contacts on the server

Your plugin can read `contacts`, `tags` and `contactTags` through `db`. Always use `reach`, because a role can be
limited to someone's own contacts:

```ts title="src/server.ts"
db.selectFrom('contacts')
  .select(['id', 'email'])
  .where(request.user.reach('contacts.view', 'contacts.ownerId'));
```

If you keep something about a contact in [a table of your own](tables.md), let it go away with the contact:

```sql
contact_id uuid primary key references contacts on delete cascade
```

When someone merges two contacts, the old one goes away, and so do the rows of your table with it. Move them to the
contact that stays:

```ts title="src/server.ts"
whenContactsMerge(async (db, { oldId, contactId }) => {
  await db.updateTable('shopOrders').set({ contactId }).where('contactId', '=', oldId).execute();
});
```

Use the `db` that you get, so both happen or neither. When your code throws an error, the contacts are not merged. This
only works while your plugin runs: what it keeps about the old contact is lost when someone merges without it.

Other systems can still have the old id. `await currentContactId(db, id)` gives the id of the contact that stayed, and
the same id when nothing was merged. `contactWasActive` and `addContactEvent` do this themselves.

When a contact does something themselves, such as placing an order, report it. Then their **Last activity** is
right, and they are first in the list:

```ts title="src/server.ts"
await contactWasActive(db, contactId, order.createdAt);
```

Without a date it is now. The date only goes forward, so you can also report things that happened earlier. Do not
use it for what a colleague does.

Do not write names or email addresses in the [activity log](activity.md) or in an address, because they stay
there after someone deletes the contact.

:::caution
A plugin is code that runs in Vocator itself. It can read and change all contacts, whatever its permissions say. Only
install plugins that you trust.
:::
