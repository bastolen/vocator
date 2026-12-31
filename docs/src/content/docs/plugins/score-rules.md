---
title: Rules for scores
description: Let people give points for something in your plugin, such as an order.
sidebar:
  order: 7
---

A plugin can add things that people do for the [rules of scores](../use/scores.md#give-points-with-rules), such as an order in a
webshop. Whoever makes a rule chooses it next to **Clicks in an email**, with the points and how often it counts.

Does your plugin decide itself how many points someone gets? Then use [`changeScores`](contacts.md#change-scores).

## The name

```json title="package.json"
"vocator": {
  "id": "shop",
  "title": "Shop",
  "contactEvents": [{ "key": "ordered", "title": "Ordered {what}" }],
  "scoreRules": [
    { "key": "ordered", "title": "Orders something", "titles": { "nl": "Bestelt iets" } }
  ]
}
```

The title goes on from "When someone", so write it like **Orders something**. A plugin with rules for scores needs a `server.ts`.

## When it happens

```ts title="src/server.ts"
const plugin: ServerPlugin = ({ db, addContactEvent, giveScorePoints }) => {
  async function saveOrder(order: Order) {
    await db.transaction().execute(async (transaction) => {
      // Save the order here, with the same transaction.
      const event = await addContactEvent(transaction, {
        contactId: order.contactId,
        kind: 'ordered',
        what: order.product,
      });
      await giveScorePoints(transaction, 'ordered', { contactId: order.contactId, event });
    });
  }
};
```

| Part        | What it is for                                                                                                |
| ----------- | ------------------------------------------------------------------------------------------------------------- |
| `contactId` | Who did it                                                                                                    |
| `event`     | The line in the timeline that shows the points. [`addContactEvent`](contacts.md#add-to-the-timeline) gives it |

Call it each time that it happens. Vocator looks which rules there are, and whether they count already today. Without a rule, it
does nothing. [Anonymous contacts](../use/contacts.md#anonymous-contacts) and people who are left out of scores get no points.

A name that is not in the `package.json` gives an error, and your transaction is undone.

Without your plugin, the rules stay. They say that something is missing, and give no points until it is back.
