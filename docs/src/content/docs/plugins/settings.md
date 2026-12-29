---
title: Settings pages
description: Give your plugin a page in the settings of Vocator.
sidebar:
  order: 6
---

Settings that a colleague chooses once, such as the address of a webshop, belong in the settings of Vocator. Your plugin
gets its own item in that menu, under **From plugins**. With more pages, each is a tab. A plugin cannot remove or change
a page of Vocator.

## Add a page

List it under `parts` in `package.json`, with a permission of your plugin:

```json title="package.json"
"vocator": {
  "id": "hello",
  "title": "Hello",
  "permissions": [
    {
      "key": "settings",
      "title": "Change the settings",
      "description": "Choose the word that it greets with."
    }
  ],
  "parts": [
    {
      "place": "settings.page",
      "key": "settings",
      "title": "Settings",
      "titles": { "nl": "Instellingen" },
      "permission": "settings"
    }
  ]
}
```

| Setting                          | What it is for                                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `place`                          | `settings.page`                                                                                                                 |
| `key`                            | The name in your code, and in the address of every tab after the first                                                          |
| `title` and `titles`             | The name of the tab, and in other languages. With one page there are no tabs, and people only see the title of your plugin      |
| `description` and `descriptions` | One line under the title, if you like                                                                                           |
| `permission`                     | Only people with this [permission](permissions.md) of your plugin see the page. Without it, the page is only for administrators |

Then export what it shows from `screen.tsx`, by its key:

```tsx title="src/screen.tsx"
import type { Parts } from '@vocator/plugin-kit/screen';

export const parts: Parts = {
  settings: { Part: HelloSettings },
};
```

Vocator shows the title and the tabs, so only make what is below them. For a few settings, a form is enough. With more of
them, use `SettingRows` and `SettingRow` of the UI kit, so the page looks like the others: they show what is set, with an
**Edit** button that opens your dialog.

## Save the settings

Vocator does not save them for you. Use [a table of your own](tables.md) and two routes:

```ts title="src/server.ts"
router.get('/settings', allow('hello.settings'), async (_request, response) => {
  response.json(await readSettings());
});

router.put('/settings', allow('hello.settings'), async (request, response) => {
  const { word } = Settings.parse(request.body);
  await db.updateTable('helloSettings').set({ word }).execute();
  response.json({ word });
});
```

The permission in `package.json` only hides the page. It is `allow` that keeps other people out, so use the same one there.
For a page without a permission, check `request.user.admin` in the route.

- Write a change in the [activity log](activity.md), so people can see who did it.
- Never send a password or a key back to the browser. Only say that it is set.
- For the settings of a way to send email, Vocator [makes the form](email.md) itself.

The [example plugin](https://github.com/bastolen/vocator/tree/main/examples/hello) has a page with one setting.
