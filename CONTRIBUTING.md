# Contributing to Vocator

Thanks for wanting to help! This guide covers how to set up the project and get a change merged.

By contributing you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md), and that your
contributions are licensed under the project's licence, [GPL-3.0-or-later](LICENSE). Security
issues go through the [security policy](SECURITY.md), not public issues.

## Getting started

Follow [Work on Vocator](README.md#work-on-vocator) in the README. If you use nvm, `nvm install`
picks the right Node.js version from `.nvmrc`.

You may not need to change Vocator at all: a [plugin](README.md#make-a-plugin) can add its own
screens and API.

## Making a change

1. For anything bigger than a small fix, open an issue first so we can agree on the approach.
2. Create a branch from `main`.
3. Make your change, and add or update tests. A new or changed component also needs its story in
   `ui-kit/stories`. Everything has to work with the keyboard and a screen reader, and in every
   language: see Accessibility and Languages in `pnpm storybook`.
4. Commit using [Conventional Commits](https://www.conventionalcommits.org) (see below).
5. Open a pull request and fill in the template. CI must pass before it can be merged.

## Tests

The tests need the database, and a browser for the components:

```bash
pnpm --filter @vocator/ui-kit exec playwright install chromium
docker compose --file compose.dev.yaml up --detach --wait
pnpm typecheck
pnpm test
```

CI runs both on every pull request, along with the builds and a check for known security problems in the
packages Vocator uses.

## Commit messages

```text
<type>(<optional scope>): <description>
```

Common types: `feat` (new feature), `fix` (bug fix), `docs`, `style`, `refactor`, `test`, `chore`,
`ci`. Add `!` after the type (such as `feat!:`) for a breaking change. Pull request titles have the
same form, and CI checks them, because a pull request lands on `main` as one commit with its title.
