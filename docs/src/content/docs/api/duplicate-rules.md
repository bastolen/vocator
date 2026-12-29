---
title: Work with duplicate rules
description: Say when two contacts may be the same person.
sidebar:
  order: 7
---

[Duplicate rules](../use/duplicates.md#rules) decide when new details belong to someone who is in Vocator already. They count
for what people fill in, for imports and for what [apps send](contacts.md#send-contacts).

```bash
curl https://vocator.example.com/api/v1/duplicate-rules \
  --header "Authorization: Bearer $VOCATOR_KEY" \
  --header "Content-Type: application/json" \
  --data '{
    "action": "show",
    "fields": [
      { "field": "lastName", "match": "text" },
      { "field": "fields.birthdate", "match": "exact" }
    ]
  }'
```

All fields of a rule have to match. `match` says how to compare one:

| Match   | For                              | What is the same                                       |
| ------- | -------------------------------- | ------------------------------------------------------ |
| `exact` | Every field                      | Only what is completely the same                       |
| `text`  | Texts, email addresses and links | Capitals, accents, spaces and punctuation do not count |
| `phone` | Phone numbers                    | The same number, with or without a country code        |

A [plugin](../plugins/contacts.md) can add more ways.

With `show`, both contacts stay and people see them as possible duplicates. With `update`, the new details go to the contact
that was there. Because two different people can look alike, that only works when every field is `exact`.

## Good to know

- After a new or changed rule, Vocator also compares the contacts that were there already. `checked` is `false` until that
  is done. With many contacts, [a command](../install/commands.md#find-duplicates) does it.
- The first rule that matches decides. `PUT /duplicate-rules/order` changes the order, and needs the IDs of all rules.
- A rule about a sensitive field needs the permission **See sensitive fields**.
- An app cannot merge contacts, or say that two of them are different people. People do that in Vocator.
