<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/src/assets/logo-dark.svg" />
  <img src="docs/src/assets/logo-light.svg" alt="Vocator" width="240" />
</picture>

[![CI](https://github.com/bastolen/vocator/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/bastolen/vocator/actions/workflows/ci.yml)
[![Licence: GPL-3.0-or-later](https://img.shields.io/badge/licence-GPL--3.0--or--later-8e1b4f.svg)](LICENSE)

**Open source marketing automation that you install yourself.** Your contacts and campaigns stay on
your own server.

Vocator is still being built. It now has users, roles, a login, plugins and an editor for
emails. Contacts, segments and campaigns come next.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/src/assets/users-dark.png" />
  <img src="docs/src/assets/users-light.png" width="880" alt="The page Users in Vocator, with the name, role and status of six people." />
</picture>

## Install

You need Docker and Git.

```bash
git clone https://github.com/bastolen/vocator.git
cd vocator
./setup.sh
docker compose up --detach --build
```

Open http://localhost:4000 and make your own account right away, because the first visitor becomes the
administrator.

## Documentation

- **Install:** [quick start](docs/src/content/docs/install/quick-start.md),
  [settings](docs/src/content/docs/install/settings.md),
  [your own domain](docs/src/content/docs/install/domain.md) and
  [upgrading](docs/src/content/docs/install/upgrade.md)
- **Use:** [users](docs/src/content/docs/use/users.md) and
  [roles](docs/src/content/docs/use/roles.md)
- **Plugins:** [add one](docs/src/content/docs/plugins/add.md) or
  [make your own](docs/src/content/docs/plugins/make.md)
- **Develop:** [run the code](docs/src/content/docs/develop/start.md) and
  [find your way in it](docs/src/content/docs/develop/structure.md)

`pnpm docs` shows all of it as a website, with search.

## Contributing

Contributions are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to help, and everyone
follows the [Code of Conduct](CODE_OF_CONDUCT.md). Found a security problem? Report it privately, as
the [security policy](SECURITY.md) describes.

## Licence

[GPL-3.0-or-later](LICENSE). The Vocator name and logo are not part of it, see [NOTICE](NOTICE).
