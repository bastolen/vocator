---
title: Make a plugin
description: Add your own screens and features to Vocator.
sidebar:
  order: 2
---

A plugin is an npm package. Copy
[examples/hello](https://github.com/bastolen/vocator/tree/main/examples/hello), which has both parts:

| File | What it does |
| --- | --- |
| `package.json` | `"vocator"` holds the id of the plugin, its title in the menu, its [permissions](permissions.md) and its [activity](activity.md) |
| `src/server.ts` | Exports a function that adds routes to an [Express](https://expressjs.com) router, at `/auth/api/plugins/<id>` |
| `src/screen.tsx` | Exports a React component, shown at `/auth/plugins/<id>` |

Leave out the file you do not need. `vite build` turns them into the `dist` folder that Vocator loads.

## The server

Your function in `server.ts` gets:

| Part | What it does |
| --- | --- |
| `router` | Only lets in people who are signed in. `request.user` is the one who asks |
| `allow('hello.greet')` | Says who may use a route, here people whose role has [that permission](permissions.md) |
| `db` | The database, through [Kysely](https://kysely.dev). `user_id` in the database is `userId` in the code |
| `record(…)` | Writes down in the [activity log](activity.md) what someone did |
| `addMailProvider({ … })` | Adds [a service to send email with](email.md) |
| `migrate({ … })` | Creates and changes [your own tables](tables.md) |

Check input with [Zod](https://zod.dev). Vocator answers with status 400 when it does not match.

:::caution
Start every route with `allow`. If one has none, your plugin does not start, and the page Plugins
says which route it is.
:::

## The screen

`@vocator/ui-kit` has the components, so your screen looks like the rest of Vocator without any CSS.
[Components](../develop/components.mdx) shows them all, with a guide for plugins and a whole screen to
copy. `@vocator/plugin-kit` connects your screen to Vocator, such as `api` to call the server.

- `useUser()` tells who is signed in, and `useUser().may('hello.greet')` what they may do. That only
  hides things, so always protect the route as well.
- Leave out `/auth` in a link to a screen of Vocator.
- Vocator has i18n support, with English and Dutch, and follows WCAG 2.2 AA. Please do the same.
- Browsers only load scripts, styles and data from Vocator itself. Get data from elsewhere in
  `server.ts`, and put images in your plugin.
- For something of your own, import a CSS file and use Vocator's values, such as
  `var(--color-action)`. Tailwind classes do not work in plugins.

## Packages

- What `server.ts` uses goes in `dependencies`.
- What `screen.tsx` uses goes in `devDependencies`, because it is built in. So do React and both kits,
  which come from Vocator itself, and icons from [Phosphor](https://phosphoricons.com)
  (`@phosphor-icons/react`).

## Translations

`"titles"` in `package.json` translates the title in the menu. [Permissions](permissions.md) have their
own translations:

```json title="package.json"
"vocator": {
  "id": "hello",
  "title": "Hello",
  "titles": { "nl": "Hallo" }
}
```

## Try it

[Run Vocator from the code](../develop/start.md), build your plugin and install its folder:

```bash
pnpm vocator plugin add ./examples/hello
```
