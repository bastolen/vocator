---
title: Start campaigns
description: Let something in your plugin start campaigns, with values that the steps can use.
sidebar:
  order: 7
---

A plugin can add ways to start a [campaign](../use/campaigns.md#what-starts-it), such as an order in a webshop. Someone who
makes a campaign chooses it next to **Someone sends a form**.
[examples/hello](https://github.com/bastolen/vocator/tree/main/examples/hello) has one that you can copy.

## The name and the fields

```json title="package.json"
"vocator": {
  "id": "shop",
  "title": "Shop",
  "campaignStarts": [
    {
      "key": "ordered",
      "title": "Someone orders",
      "titles": { "nl": "Iemand bestelt" },
      "fields": [
        { "name": "number", "title": "Order number", "type": "text" },
        { "name": "total", "title": "Total", "titles": { "nl": "Totaal" }, "type": "number" },
        { "name": "delivery", "title": "Delivery", "type": "date" }
      ]
    }
  ]
}
```

The `fields` are what comes with the start. The type is `text`, `number`, `date`, `date-time` or `yes-no`. In the campaign,
people can:

- show them in an email, such as `{{start:total}}`
- wait until a date, or a number of days before or after it
- split on them

The same happening can also end a wait: in the step [**Wait until**](../use/campaigns.md#wait-until), people choose it under
**From plugins**. You do not have to do anything for that.

## When it happens

```ts title="src/server.ts"
const plugin: ServerPlugin = ({ db, startCampaigns }) => {
  async function saveOrder(order: Order) {
    await db.transaction().execute(async (transaction) => {
      // Save the order here, with the same transaction.
      await startCampaigns(transaction, 'ordered', {
        contactId: order.contactId,
        once: order.number,
        values: { number: order.number, total: order.total, delivery: '2027-03-31' },
      });
    });
  }
};
```

| Part        | What it is for                                                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `contactId` | Who starts                                                                                                                             |
| `once`      | What it is about, such as the number of the order. The same one never starts a campaign twice, so you can call it again after an error |
| `values`    | The fields, by their name. A date is like `2027-03-31`, and a moment is a `Date`. Leave out what is not known                          |

This starts every campaign that is live and begins with it. Whoever is in a campaign that waits for it goes on. No step happens yet: the command
[`campaign:run`](../install/commands.md#do-the-steps-of-campaigns) does those. While a campaign is paused, Vocator keeps the
start. The values stay as they were, also when the order changes later.

A name that is not in the `package.json`, or a value of another type, gives an error, and your transaction is undone.

:::caution
Everyone who works on campaigns can use the values, and emails can show them. Leave out what is sensitive. Do not start a
campaign from a [step of your plugin](campaign-steps.md) that can be in the same campaign, because it would start itself
again and again.
:::

The timeline of the contact says what started the campaign, with the title. Without your plugin, the campaign stays, with a
mark that says which plugin is missing. Nobody starts until it is back.
