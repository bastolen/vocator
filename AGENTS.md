# Guidance for coding agents

Vocator is a self-hosted application for marketing automation: contacts, segments, emails, forms, landing pages and
campaigns. It is TypeScript everywhere, with Node.js, PostgreSQL and React, in one repository with pnpm.

Read these before you change something. This file only sums them up:

- [CONTRIBUTING.md](CONTRIBUTING.md): from an idea to a merged pull request
- [Work on Vocator](docs/src/content/docs/develop/start.md): setup, checks and all commands
- [Where the code is](docs/src/content/docs/develop/structure.md): the folders, and the rules of each feature

## Commands

```bash
pnpm install
pnpm dev                                         # The database, an inbox for emails, and Vocator with live reload
pnpm typecheck
pnpm lint:fix && pnpm format                     # Repairs most problems with style
pnpm lint && pnpm format:check
pnpm exec vitest run --changed origin/main       # Only the tests that your change can affect
pnpm exec vitest run server/src/activity.test.ts # One file
pnpm test                                        # Everything, which takes long
```

- The tests need the database that `pnpm dev` starts. They make databases of their own in it.
- `pnpm dev:reset` deletes the development database, and `docker/` holds its files. Leave both alone, unless you are asked.
- A command is called `type:action` or `type:subtype:action`. With `dev:` in front it uses the development database.

## Code

- Look for what is there before you add something: a component in `ui-kit`, a function in `server/src`, a pattern in a
  feature that looks like yours.
- Do not use `any` or `!`. Check the value, or use `sure()` when it is always there.
- Comment what the code cannot say itself, in short and plain sentences. ESLint asks for a comment above a function with
  a lot of logic.
- Put a test next to the code, as `*.test.ts` or `*.test.tsx`. Test what people notice, not how the code does it.
- Change the tables with a new file in `server/src/migrations`, and add it to `index.ts` there. Never change a migration
  that has been released.
- Everything that happens to a contact goes in their timeline, with what changed and who or what did it.
- A new table with something about a contact also needs a place in `merge-contacts.ts`.
- The server does not work in the background. Work that can take long gets a command, in small parts that can stop and go
  on.
- A request to an address that someone filled in goes through `outgoing.ts`, never through `fetch`.

## Screens

- Build them from `@vocator/ui-kit`. A new or changed component needs a story in `ui-kit/stories`.
- Words are in a `words.ts`, in English and Dutch, and never in a component. Follow [Voice](ui-kit/docs/voice.mdx).
- Everything works with the keyboard and a screen reader (WCAG 2.2 AA), from right to left, in light and dark, and on a
  phone. See [Accessibility](ui-kit/docs/accessibility.mdx) and [Languages](ui-kit/docs/languages.mdx).

## Plugins

Plugins use `@vocator/plugin-kit` and `@vocator/ui-kit`, and what the [plugin docs](docs/src/content/docs/plugins/make.md)
describe. They add things and never remove any. When you add something for plugins:

- describe it in those docs
- use it in `examples/test-plugin`, or a test fails
- keep what is already there working, because other people's plugins depend on it

## Documentation

A change and its documentation go in the same pull request. The pages are in `docs/src/content/docs`.
[Write documentation](docs/src/content/docs/develop/documentation.md) explains how. Run `pnpm docs:build` to find broken
links.

## Commits and pull requests

- Use [Conventional Commits](https://www.conventionalcommits.org), with lines of at most 100 characters. A Git hook
  checks them.
- A pull request lands on `main` as one commit with its title, so the title has the same form.
- Keep a pull request to one subject, and fill in the template.
- Never commit a secret or the data of a real person. Use made-up names and addresses such as `ada@example.com`.
