# Contributing to Vocator

Thanks for wanting to help! This guide covers how to set up the project and get a change merged.

By contributing you agree to follow the [Code of Conduct](CODE_OF_CONDUCT.md), and that your
contributions are licensed under the project's licence, [GPL-3.0-or-later](LICENSE), including its
[exception for plugins](PLUGIN_EXCEPTION.md). Security issues go through the
[security policy](SECURITY.md), not public issues.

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
5. Open a pull request and fill in the template. CI must pass and a
   maintainer must approve it before it can be merged.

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
if it can skip tests too. After a merge, `main` runs all of them.

## Commit messages

A Git hook checks that commit messages have this form:

```text
<type>(<optional scope>): <description>
```

Common types: `feat` (new feature), `fix` (bug fix), `docs`, `style`, `refactor`, `test`, `chore`,
`ci`. Add `!` after the type (such as `feat!:`) for a breaking change. Pull request titles have the
same form, and CI checks them, because a pull request lands on `main` as one commit with its title.

## Releases

Release Please keeps a pull request open with the next version and the changelog, made from the commit messages on
`main`. Merging it publishes the release, and then `.github/workflows/release.yml`:

1. builds the Docker image for Intel/AMD and ARM from the commit of the release
2. publishes it as `bastolen/vocator` on Docker Hub, with a copy at `ghcr.io/bastolen/vocator`, with the version as its
   tag and as `latest`
3. moves the `production` branch to the release

When a step fails, choose **Re-run failed jobs**. Nobody can move `production` by hand, not even an administrator.

An image comes with a list of what is inside, and with proof that GitHub made it from this repository:

```bash
gh attestation verify oci://docker.io/bastolen/vocator:<version> --repo bastolen/vocator
docker buildx imagetools inspect bastolen/vocator:<version> --format '{{ json .SBOM }}'
```

An administrator of the repository sets this up once:

- **The GitHub app for Release Please**, with write access to contents, issues and pull requests. Its client ID is the
  variable `RELEASE_APP_CLIENT_ID`, and its private key the secret `RELEASE_APP_PRIVATE_KEY`.
- **Docker Hub**: the public repository `bastolen/vocator` and an access token that can read and write. Your name there is
  the variable `DOCKERHUB_USERNAME`, and the token the secret `DOCKERHUB_TOKEN`.
- **The rules of `main` and `production`**: under **Settings → Rules → Rulesets**, choose **New ruleset** and
  **Import a ruleset** for each file in `.github/rulesets`. Check that the GitHub app is on the bypass list of
  `production-only-releases.json` before you click **Create**, or a release cannot move `production`.
- **The package on GitHub**: make it public after the first release.

`main` has two rulesets. `main.json` asks for a pull request with green checks, from everyone. `main-approval.json` asks for
the approval of a code owner, and only there administrators are on the bypass list. So they can merge their own pull
requests without an approval, but never without the checks.

The files in `.github/rulesets` are copies. GitHub does not read them, so a change in them does nothing by itself: change
the rule on GitHub too. When a ruleset is gone on GitHub, import its file again, or add it from the command line:

```bash
gh api --method POST repos/bastolen/vocator/rulesets --input .github/rulesets/main.json
```
