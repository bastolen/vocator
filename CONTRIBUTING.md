# Contributing to Vocator

Thanks for wanting to help! Vocator is at the very start, so this guide is short and grows with the
code.

By contributing you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md), and that your
contributions are licensed under the project's licence, [GPL-3.0-or-later](LICENSE). Security
issues go through the [security policy](SECURITY.md), not public issues.

## Getting started

You need Node.js 26 and pnpm. If you use nvm, `nvm install` picks the right Node.js version from
`.nvmrc`. Then install the packages:

```bash
pnpm install
```

## Making a change

1. For anything bigger than a small fix, open an issue first so we can agree on the approach.
2. Create a branch from `main`.
3. Make your change, and add or update tests.
4. Commit using [Conventional Commits](https://www.conventionalcommits.org) (see below).
5. Open a pull request and fill in the template. CI must pass before it can be merged.

## Commit messages

```text
<type>(<optional scope>): <description>
```

Common types: `feat` (new feature), `fix` (bug fix), `docs`, `style`, `refactor`, `test`, `chore`,
`ci`. Add `!` after the type (such as `feat!:`) for a breaking change. Pull request titles have the
same form, and CI checks them, because a pull request lands on `main` as one commit with its title.
