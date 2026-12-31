---
title: Items in categories
description: Let people put the items of your plugin in the categories of Vocator.
sidebar:
  order: 8
---

People keep emails, forms and other items that belong together in a [category](../use/categories.md). Your plugin can add a
kind of item, such as products. They are then on the page of a category and in **Add items**, next to those of Vocator.

## Add a kind

```ts title="src/server.ts"
addCategoryKind('products', {
  title: 'Products',
  titles: { nl: 'Producten' },
  icon: 'money',
  permission: 'webshop.view',
  editPermission: 'webshop.edit',
  async load({ db, ids }) {
    const products = await db
      .selectFrom('webshopProducts')
      .select(['id', 'name', 'stock'])
      .$if(Boolean(ids), (query) => query.where('id', 'in', ids ?? []))
      .execute();
    return products.map(({ id, name, stock }) => ({
      id,
      name,
      to: `/plugins/webshop/products/${id}`,
      ...(!stock && { detail: 'Sold out', details: { nl: 'Uitverkocht' } }),
    }));
  },
});
```

| Setting              | What it is for                                                                                                        |
| -------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `title` and `titles` | The name of more than one, and in other languages                                                                     |
| `icon`               | One of the icons for [Needs attention](dashboard.md#add-to-needs-attention)                                           |
| `permission`         | Only people with this permission see the items                                                                        |
| `editPermission`     | Who may put an item in a category. Without it, that is everyone who sees the items                                    |
| `load`               | Gives all items, or only those with these `ids`. Leave out what does not exist any more                               |
| `reach`              | `false` when the permission is [`owned`](permissions.md#items-that-belong-to-someone), but the items belong to nobody |

An item has an `id` of at most 200 characters that never changes, a `name`, and the screen that it opens in `to`. `detail`
and `details` say what else people have to know, in a few words.

When a role can be limited to someone's own items, `load` has to use `reach`, as in every
[route](permissions.md#items-that-belong-to-someone).

## Copy and delete

Vocator does not know when you delete or copy an item, so tell it, in the same transaction:

```ts title="src/server.ts"
await forgetCategoryItem(transaction, 'products', id);
await copyCategories(transaction, 'products', id, copy.id);
```

## On your own screens

`CategoryField` shows the categories of one item, and saves every change at once. So do not put it in a form with a button to
save. The `kind` has the id of your plugin in front of the key:

```tsx title="src/screen.tsx"
<CategoryField kind="webshop:products" id={product.id} />
```

`useCategoryFilter` gives a list the same filter as the lists of Vocator:

```tsx title="src/screen.tsx"
const { field, shown, loading, matches, tags } = useCategoryFilter('webshop:products');
const visible = products.filter(({ id }) => matches(id));
```

| Part      | What it is                                                               |
| --------- | ------------------------------------------------------------------------ |
| `field`   | The filter, to put next to your search. Empty while there is no category |
| `shown`   | Whether there are categories to show in the list                         |
| `loading` | Wait for this before you show the list                                   |
| `matches` | Whether an item fits what people chose                                   |
| `tags`    | The categories of an item, to show in the list                           |
| `reload`  | Loads them again, after you added or deleted an item                     |

People who may not see categories get none of this, and the list stays whole. The
[test plugin](https://github.com/bastolen/vocator/tree/main/examples/test-plugin) uses all of it.
