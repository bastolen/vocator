---
title: Activity
description: Write down in the activity log what people do with your plugin.
sidebar:
  order: 5
---

Administrators read in the [activity log](../use/activity.md) who did what. Describe the entries of
your plugin in its `package.json`:

```json title="package.json"
"vocator": {
  "id": "hello",
  "title": "Hello",
  "activity": [
    {
      "key": "greeted",
      "label": "Greeting",
      "labels": { "nl": "Begroeting" },
      "sentence": "{who} greeted {what}",
      "sentences": { "nl": "{who} heeft {what} begroet" }
    }
  ]
}
```

`label` is for the filter. In `sentence`, `{who}` becomes the person who did it, and `{what}` the
subject. Then call `record` in the same transaction as the change, so both are saved or neither is:

```ts title="src/server.ts"
await db.transaction().execute(async (transaction) => {
  const userId = request.user.id;
  await transaction.insertInto('helloGreetings').values({ name, userId }).execute();
  await record(transaction, { kind: 'greeted', userId, subject: { name }, address: request.ip });
});
```

`details` holds what else to know, such as `{ name: ['Spring', 'Summer'] }` for a value that changed.

The activity log may show the IP address. When your plugin sends an email about what someone else did, use their
name and never an IP address.

:::caution
Never put a password, a link or a code in an entry.
:::
