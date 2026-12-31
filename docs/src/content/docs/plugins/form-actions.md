---
title: Form actions
description: Let something happen after someone sent a form.
sidebar:
  order: 7
---

A plugin can add an action to forms, such as sending a card. People choose it under
[When someone sends it](../use/forms.md#actions), next to the actions of Vocator.
[examples/hello](https://github.com/bastolen/vocator/tree/main/examples/hello) has an action that you can copy.

## The name and the fields

```json title="package.json"
"vocator": {
  "id": "cards",
  "title": "Cards",
  "formActions": [
    {
      "key": "card",
      "title": "Send a card",
      "titles": { "nl": "Een kaart sturen" },
      "needsContact": true,
      "fields": [
        { "key": "words", "title": "Words on the card", "titles": { "nl": "Tekst op de kaart" }, "required": true }
      ]
    }
  ]
}
```

| Part           | What it is for                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------- |
| `needsContact` | Skips the action for an [anonymous contact](../use/contacts.md#anonymous-contacts)                                  |
| `fields`       | What people fill in when they add the action. Leave it out when there is nothing to choose                          |
| `required`     | Nobody can publish the form while this field is empty                                                               |
| `permission`   | Only people with that [permission](permissions.md) of your plugin can publish a form with a new action of this kind |

Vocator makes the window with the fields, so you do not need a screen for it.

## What it does

```ts title="src/server.ts"
const plugin: ServerPlugin = ({ addFormAction, addContactEvent }) => {
  addFormAction('card', async (db, { contactId, entry, settings }) => {
    await sendCard({ words: settings.words, reference: entry.id });
    await addContactEvent(db, { contactId: contactId!, kind: 'card' });
  });
};
```

You get:

| Part        | What it is                                                                                |
| ----------- | ----------------------------------------------------------------------------------------- |
| `form`      | The `id` and the `name` of the form                                                       |
| `entry`     | The `id` of the [entry](../use/form-entries.md), and `createdAt`                          |
| `contactId` | Who sent it, or `null` for an anonymous contact                                           |
| `answers`   | The answers by the name of the question. Those for sensitive contact fields are not in it |
| `settings`  | What people filled in for this form, by the key of the field                              |

Visitors do not wait for it, and it never runs for spam. The entry shows whether it worked.

Everything that you do to a contact belongs in the [timeline](contacts.md#add-to-the-timeline). Vocator adds by itself
which form it was.

:::caution
Throw an error when it did not work. Vocator then undoes what you did with `db`, and tries again later. It cannot undo what
you did in another system, so make sure that doing it twice does no harm. The `id` of the entry stays the same, so
another system can recognize it.
:::
