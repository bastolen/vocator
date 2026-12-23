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
| `package.json` | `"vocator": { "id": "hello", "title": "Hello" }` names the plugin and its menu item |
| `src/server.ts` | Exports a function that gets an [Express](https://expressjs.com) `router` for `/api/plugins/<id>` and the database, `db` |
| `src/screen.tsx` | Exports a React component, shown at `/plugins/<id>` |

Leave out the file you do not need. `vite build` turns them into the `dist` folder that Vocator loads.

- Packages used by `server.ts` go in `dependencies`. Packages used by `screen.tsx` go in
  `devDependencies`, because they are built in.
- Check input with [Zod](https://zod.dev). Vocator answers with status 400 when it does not match.
- React and `@vocator/plugin-kit/screen` come from Vocator itself, so every plugin uses the same copy.
- For looks, use the components from `@vocator/plugin-kit/screen` or import your own CSS file.
  Tailwind classes only work inside Vocator, not in plugins.

To try your plugin, build it and install its folder with `pnpm vocator plugin add ./examples/hello`.

## Work on Vocator

You need Node.js 26, pnpm and Docker.

```bash
pnpm install
docker compose up --detach db
pnpm dev
```

Open http://localhost:5173. Check your work with `pnpm typecheck` and `pnpm test`.

| Folder | What is in it |
| --- | --- |
| `server` | The API, the command line and the plugin loader. Node.js runs the TypeScript as it is |
| `web` | The screens, in React |
| `plugin-kit` | What plugins can use from Vocator |
| `examples` | Example plugins |

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to help, and everyone follows the
[Code of Conduct](CODE_OF_CONDUCT.md). Found a security problem? Report it privately, as the
[security policy](SECURITY.md) describes.

## Licence

[GPL-3.0-or-later](LICENSE). The Vocator name and logo are not part of it, see [NOTICE](NOTICE).
