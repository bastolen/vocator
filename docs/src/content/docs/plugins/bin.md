---
title: Bin
description: Let people restore what they delete in your plugin.
sidebar:
  order: 6
---

What people delete in your plugin can go in the [bin](../use/bin.md) of Vocator, so they can restore it for 30 days. Vocator does the
page, the search, the permissions, the activity log and the command that deletes it for good after 30 days.

Put each kind in `package.json`:

```json title="package.json"
"vocator": {
  "id": "courses",
  "title": "Courses",
  "permissions": [
    { "key": "delete", "title": "Delete courses", "description": "Delete a course and restore it" }
  ],
  "binKinds": [
    { "key": "course", "title": "Course", "titles": { "nl": "Cursus" }, "permission": "delete" }
  ]
}
```

`permission` is one of [the permissions of your plugin](permissions.md). Whoever has it sees this kind in the bin, and may restore it
and delete it for good.

Keep the row in your own table, and write down when it was deleted. Then say what Vocator has to do:

```ts title="src/server.ts"
vocator.addBinKind('course', {
  async restore(db, id) {
    await db.updateTable('courses').set({ deletedAt: null }).where('id', '=', id).execute();
  },
  async erase(db, id) {
    await db.deleteFrom('courses').where('id', '=', id).execute();
  },
});

router.delete('/courses/:id', allow('courses.delete'), async (request, response) => {
  const { id } = Id.parse(request.params);
  await db.transaction().execute(async (transaction) => {
    const course = await transaction
      .updateTable('courses')
      .set({ deletedAt: new Date() })
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .returning('name')
      .executeTakeFirst();
    if (course) {
      await vocator.moveToBin(transaction, {
        ...{ kind: 'course', id, name: course.name, userId: request.user.id },
      });
    }
  });
  response.json({});
});
```

- Use the `db` that you get. It is one transaction with the change of the bin, so an error undoes both.
- Leave out what is in the bin everywhere in your plugin, such as with `where('deletedAt', 'is', null)`.
- If the item can be in a [category](categories.md), use the same key for both kinds. Leave it out in `load` while it is in the bin, and
  call `forgetCategoryItem` in `erase`, not before. Then it is in its categories again after restoring.
- When the permission goes [as far as someone's own work](permissions.md), give `ownerId` to `moveToBin`. Then people only
  see their own in the bin.
- `restore` can return another name, such as `{ name: 'Pottery 2' }` when the old one was taken in the meantime.
- After someone removes your plugin, what it put in the bin stays in the database, but nobody sees it.
