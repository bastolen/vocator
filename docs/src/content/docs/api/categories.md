---
title: Work with categories
description: Read what belongs together, and put items in a category.
sidebar:
  order: 9
---

A [category](../use/categories.md) holds what belongs together, such as the emails, forms and landing pages of an open day.
An app has its own permissions for **Categories**. An app that you made earlier does not have them, so switch them on there
first.

## Find what is in a category

`GET /categories` gives all categories, and `GET /categories/{id}` one with its items. An app only gets the kinds of items
that it may view.

Campaigns, segments, emails, forms and landing pages say in `categories` which ones they are in. That is `null` for an app
without **View** for categories. Their lists have a filter:

```bash
curl "https://vocator.example.com/api/v1/pages?status=published&category=0199f210-2c4e-7a6b-8d0f-1a3c5e7b9d2f" \
  --header "Authorization: Bearer $VOCATOR_KEY"
```

With `category=none` you get what is not in any category.

## Put items in a category

```bash
curl https://vocator.example.com/api/v1/categories/0199f210-2c4e-7a6b-8d0f-1a3c5e7b9d2f/items \
  --header "Authorization: Bearer $VOCATOR_KEY" \
  --header "Content-Type: application/json" \
  --data '{ "items": [{ "kind": "emails", "id": "0199f200-1a2b-7c3d-8e4f-5a6b7c8d9e0f" }] }'
```

- The `kind` is `campaigns`, `segments`, `emails`, `forms` or `pages`. For a [plugin](../plugins/categories.md), it has the ID of
  the plugin in front, such as `shop:products`.
- The app needs **Edit** for categories and **View** for that kind of item. It does not need **Edit** for the item, because the
  item itself does not change.
- `DELETE /categories/{id}/items/{kind}/{item}` takes an item out, and leaves the item itself.
- Deleting a category never deletes what is in it.
