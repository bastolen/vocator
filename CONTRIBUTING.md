# Contributing to Vocator

Thanks for wanting to help! This guide covers how to set up the project and get a change merged.

By contributing you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md), and that your
contributions are licensed under the project's licence, [GPL-3.0-or-later](LICENSE). Security
issues go through the [security policy](SECURITY.md), not public issues.

## Getting started

Follow [Work on Vocator](docs/src/content/docs/develop/start.md). If you use nvm, `nvm install`
picks the right Node.js version from `.nvmrc`.

You may not need to change Vocator at all: a [plugin](docs/src/content/docs/plugins/make.md) can add its own
screens and API.

## Making a change

1. For anything bigger than a small fix, open an issue first so we can agree on the approach.
2. Create a branch from `main`.
3. Make your change, and add or update tests and the
   [documentation](docs/src/content/docs/develop/documentation.md). A new or changed component also needs its story in
   `ui-kit/stories`. Everything has to work with the keyboard and a screen reader, and in every
   language: see Accessibility and Languages in `pnpm storybook`. What happens with a contact always goes in their
   timeline, with who did it or what caused it: see
   [Where the code is](docs/src/content/docs/develop/structure.md#the-server).
4. Commit using [Conventional Commits](https://www.conventionalcommits.org) (see below).
5. Open a pull request and fill in the template. CI must pass before it can be merged.

## Code style

ESLint, Stylelint and Prettier decide the style, and a Git hook runs them on the files in your commit.
[Code style](docs/src/content/docs/develop/start.md#code-style) explains the commands.

## Tests

[Check your work](docs/src/content/docs/develop/start.md#check-your-work) explains how to run them. CI
runs them on every pull request, along with the linters, the builds and a check for known security
problems in the packages Vocator uses.

A pull request that only changes the documentation or the linters skips the tests, and one that can't
affect the UI kit skips the tests of its stories. When a change can affect the Docker image, GitHub also builds
it and tries it with `.github/check-image.sh`, which you can run yourself too. The rules are in `.github/tests-to-run.sh`: add a new folder there
if it can skip tests too. After a merge, `main` skips the tests when the pull request already passed
with exactly the same files, and runs all of them otherwise.

## Commit messages

A Git hook checks that commit messages have this form:

```text
<type>(<optional scope>): <description>
```

Common types: `feat` (new feature), `fix` (bug fix), `docs`, `style`, `refactor`, `test`, `chore`,
`ci`. Add `!` after the type (such as `feat!:`) for a breaking change. Pull request titles have the
same form, and CI checks them, because a pull request lands on `main` as one commit with its title.
