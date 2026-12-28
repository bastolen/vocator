---
title: Work with contact fields
description: Set up the contact fields that another system fills in.
sidebar:
  order: 3
---

With the permissions for **Contact fields**, an app can make the [fields](../use/contact-fields.md) that it needs. So a
webshop can set up Vocator by itself, before it sends the first contacts.

## Make a field

```bash
curl https://vocator.example.com/api/v1/contact-fields \
  --header "Authorization: Bearer $VOCATOR_KEY" \
  --header "Content-Type: application/json" \
  --data '{
    "name": "favorite_course",
    "title": "Favorite course",
    "type": "choice",
    "options": [
      { "label": "Ceramics", "value": "ceramics" },
      { "label": "Life drawing", "value": "drawing" }
    ]
  }'
```

Contacts then have it as `"fields": { "favorite_course": "ceramics" }`. The `name` and the `type` never change, and the
`title` is what people see.

When the field is there already, the answer is `field-name-taken`. So a script can send this every time it starts.

## Change a field

`PATCH /contact-fields/{id}` changes what you send, and leaves the rest. Only `options` always has the whole list.

Do contacts have an option that you leave out? Then say in `replace` which value they get, or `null` for none:

```json
{
  "options": [{ "label": "Ceramics", "value": "ceramics" }],
  "replace": { "drawing": null }
}
```

The timeline of those contacts says that your app did it.

## Delete a field

This takes the field away from every contact. It does not work while an email, a pattern, a form, a segment or a duplicate rule
uses the field: the answer is then `field-in-use`.

For 30 days, someone can restore the field with its values in Vocator. An app cannot do that, and cannot erase the values
earlier either.

## Groups and order

The groups are the tabs on the page of a contact. `GET /contact-field-groups` gives them in their order, with the fields
of each. To move something, change that list and send it back with `PUT /contact-field-groups`.

The fields that every contact has are in it as `firstName`, `lastName`, `email`, `phone` and `externalId`. The others start
with `fields.`, such as `fields.favorite_course`.

## Sensitive fields

An app can always make a field sensitive. To make one not sensitive any more, it needs the permission **See sensitive
fields**, because everyone who sees contacts can read the values after that.
