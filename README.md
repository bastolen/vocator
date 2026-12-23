# Vocator

Open source marketing automation that you install yourself. So far it has a server, screens, users
with roles, and a plugin system. The marketing features are still to come.

## Run Vocator

You need Docker.

```bash
./setup.sh
docker compose up --detach --build
```

The first command makes a file named `.env` with your settings. Then open Vocator, at
http://localhost:4000 unless you chose another address, and make your own account. You are the first
administrator, and invite others under Users.

Do this right away. Until there is a first user, anyone who can open the address can become it. After
that, the setup is closed.

You can also make an administrator in the terminal, for example when none can log in any more:

```bash
docker compose exec vocator vocator create:admin
```

It asks for an email address, a name and a password. In a script, use
`docker compose exec -T vocator vocator create:admin --email you@example.com --name "Your Name" --link`,
which prints a link to choose a password. `create:admin --help` explains the options.

### Settings

Everything you can set is in `.env`, with an explanation next to it: the address, the port, the name
of your organisation, the mail server, the secret and the database password. Run
`docker compose up --detach` after a change.

Keep `.env` to yourself, and apart from copies of the database: who has both can log in as anyone.

PostgreSQL only reads `DATABASE_PASSWORD` when it starts for the first time. To change it later, run
this, put the same password in `.env`, and run `docker compose up --detach`:

```bash
docker compose exec db psql -U vocator -c '\password'
```

### Open it to other people

Vocator only answers on the computer it runs on, because passwords need https. Put a web server that
arranges https in front of it, such as [Caddy](https://caddyserver.com), and set `PUBLIC_URL`:

```
vocator.example.com {
  reverse_proxy localhost:4000
}
```

### Upgrade

Make a copy of the database, then get the new version and start it. Vocator updates its tables by
itself. Going back to an older version means putting that copy back.

```bash
docker compose exec -T db pg_dump -U vocator vocator > vocator-backup.sql
git pull
docker compose up --detach --build
```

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
| `package.json` | `"vocator"` holds the id of the plugin, its title in the menu, and its permissions. `"titles": { "nl": "Hallo" }` translates the title, and `"labels"` does the same for a permission |
| `src/server.ts` | Exports a function that adds routes to an [Express](https://expressjs.com) `router`, at `/auth/api/plugins/<id>` |
| `src/screen.tsx` | Exports a React component, shown at `/auth/plugins/<id>`. Leave out `/auth` in a link to a screen of Vocator |

Leave out the file you do not need. `vite build` turns them into the `dist` folder that Vocator loads.

Your function in `server.ts` gets:

| | |
| --- | --- |
| `router` | Only lets in people who are logged in. `request.user` is the one who asks |
| `allow('hello.greet')` | Put this in a route to keep it for people whose role has that permission |
| `db` | The database, through [Kysely](https://kysely.dev). `user_id` in the database is `userId` in the code |
| `migrate({ … })` | Creates and changes your own tables, see below |

In `screen.tsx`, `useUser()` tells who is logged in and `useUser().may('hello.greet')` what they may
do. That only hides things: always protect the route as well.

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
- Browsers only load scripts, styles and data from Vocator itself. Get data from elsewhere in
  `server.ts`, and put images in your plugin.
- For something of your own, import a CSS file and use Vocator's values, such as
  `var(--color-action)`. Tailwind classes only work inside Vocator, not in plugins.
- React and both kits come from Vocator itself, so every plugin uses the same copy. Put them in your
  `devDependencies`.

### Permissions

Administrators give the permissions in your `package.json` to roles. Add `"owned": true` to one about
items that belong to someone. A role can then have it for all items, for those of people with the same
role, or only for someone's own. `reach` selects the right ones:

```ts
db.selectFrom('helloGreetings').selectAll().where(request.user.reach('hello.view', 'userId'))
```

Keys that end in `view`, `edit`, `delete` or `send` share one row under Roles, with a column for each.
Any other key gets a row of its own.

### Tables

Vocator and plugins change the database in the same way: with a list of migrations, which each run
once, in order of their names. Never change one that people already have. Add a new one instead. Start
the names of your tables with the id of your plugin. They stay when the plugin is removed.

### Try it

To try your plugin, build it and install its folder with `pnpm vocator plugin add ./examples/hello`.

## Work on Vocator

You need Node.js 26, pnpm and Docker.

```bash
pnpm install
pnpm dev
```

Vocator is now at http://localhost:4100. The browser follows every change to the screens, and the
server starts again after every change to its code. The terminal shows each request and each mistake.
The database is new and empty, so the first screen asks you to make your own account. You can also do
one of these in a second terminal:

```bash
pnpm create:admin   # makes an administrator, and asks for the email address, name and password
pnpm dev:examples   # adds a few example people and roles
```

Emails go to an inbox on your own computer, at http://localhost:4103, and never to a real address.

The database and the inbox run in Docker, apart from a Vocator that you really use. `pnpm dev:reset`
deletes both, so the next `pnpm dev` begins empty.

Check your work with `pnpm typecheck` and `pnpm test`. The tests of the components run in a browser, which you download
once with
`pnpm --filter @vocator/ui-kit exec playwright install chromium`.

| Folder | What is in it |
| --- | --- |
| `server` | The API, the command line and the plugin loader. Node.js runs the TypeScript as it is. Changes to the tables are in `server/src/migrations` |
| `web` | The screens, in React |
| `plugin-kit` | What connects a plugin to Vocator: the build, the server part and calls to the API |
| `ui-kit` | The components, colours and type that Vocator and every plugin use, with their rules and examples. `pnpm storybook` shows them at http://localhost:6006 |
| `emails` | The emails that Vocator itself sends, such as invitations, made with React Email. They have nothing to do with the emails of a campaign |
| `examples` | Example plugins |

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains how to help, and everyone follows the
[Code of Conduct](CODE_OF_CONDUCT.md). Found a security problem? Report it privately, as the
[security policy](SECURITY.md) describes.

## Licence

[GPL-3.0-or-later](LICENSE). The Vocator name and logo are not part of it, see [NOTICE](NOTICE).
