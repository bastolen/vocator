# Vocator

Open source marketing automation that you install yourself. This is the foundation: a server, the
screens and a plugin system. The marketing features are still to come, and so is the login, so do
not put it on the internet yet.

## Run Vocator

You need Docker.

```bash
docker compose up --detach --build
```

Open http://localhost:4000.

## Add a plugin

```bash
docker compose exec vocator vocator plugin add <npm package or URL>
docker compose restart vocator
```

Nothing is rebuilt. `vocator plugin list` and `vocator plugin remove <package name>` work the same
way. A plugin can do everything Vocator can, so only install plugins you trust.

## Make a plugin

A plugin is an npm package. Copy [examples/hello](examples/hello), which has both parts:

| File | What it does |
| --- | --- |
| `package.json` | `"vocator": { "id": "hello", "title": "Hello" }` names the plugin and its menu item. `"titles": { "nl": "Hallo" }` translates it |
| `src/server.ts` | Exports a function that gets an [Express](https://expressjs.com) `router` for `/api/plugins/<id>` and the database, `db` |
| `src/screen.tsx` | Exports a React component, shown at `/plugins/<id>` |

Leave out the file you do not need. `vite build` turns them into the `dist` folder that Vocator loads.

- Packages used by `server.ts` go in `dependencies`. Packages used by `screen.tsx` go in
  `devDependencies`, because they are built in.
- Check input with [Zod](https://zod.dev). Vocator answers with status 400 when it does not match.
- `@vocator/plugin-kit` connects a plugin to Vocator, such as `api` to call the API.
  `@vocator/ui-kit` has the components, so screens look like the rest of Vocator without any CSS.
  `pnpm storybook` shows them, with a guide for plugins and a whole screen as an example.
- Vocator has i18n support, with English and Dutch, and follows WCAG 2.2 AA. Please do the same in
  your plugin. The guide in Storybook explains how.
- Icons come from [Phosphor](https://phosphoricons.com). Add `@phosphor-icons/react` to your
  `devDependencies`.
- For something of your own, import a CSS file and use Vocator's values, such as
  `var(--color-action)`. Tailwind classes only work inside Vocator, not in plugins.
- React and both kits come from Vocator itself, so every plugin uses the same copy. Put them in your
  `devDependencies`.

To try your plugin, build it and install its folder with `pnpm vocator plugin add ./examples/hello`.

## Work on Vocator

You need Node.js 26, pnpm and Docker.

```bash
pnpm install
docker compose up --detach db
pnpm dev
```

Open http://localhost:5173. Check your work with `pnpm typecheck` and `pnpm test`. The tests of the
components run in a browser, which you download once with
`pnpm --filter @vocator/ui-kit exec playwright install chromium`.

| Folder | What is in it |
| --- | --- |
| `server` | The API, the command line and the plugin loader. Node.js runs the TypeScript as it is |
| `web` | The screens, in React |
| `plugin-kit` | What connects a plugin to Vocator: the build, the server part and calls to the API |
| `ui-kit` | The components, colours and type that Vocator and every plugin use, with their rules and examples. `pnpm storybook` shows them at http://localhost:6006 |
| `examples` | Example plugins |

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to help, and everyone follows the
[Code of Conduct](CODE_OF_CONDUCT.md). Found a security problem? Report it privately, as the
[security policy](SECURITY.md) describes.

## Licence

[GPL-3.0-or-later](LICENSE). The Vocator name and logo are not part of it, see [NOTICE](NOTICE).
