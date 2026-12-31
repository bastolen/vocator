<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/src/assets/logo-dark.svg" />
  <img src="docs/src/assets/logo-light.svg" alt="Vocator" width="240" />
</picture>

[![CI](https://github.com/bastolen/vocator/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/bastolen/vocator/actions/workflows/ci.yml)
[![Licence: GPL-3.0-or-later](https://img.shields.io/badge/licence-GPL--3.0--or--later-8e1b4f.svg)](LICENSE)

**Marketing automation you can call your own.** Open source, on your own server.

- **Contacts** with your own fields, a timeline, import and export, and rules that find duplicates
- **Segments** that keep themselves up to date, and **scores** that show how involved someone is
- **Emails** in an editor with blocks, themes and patterns, to one person or to whole segments
- **Campaigns** that send emails, wait, split and change contacts by themselves
- **Forms and landing pages**, at your own address or on your website
- **A library** for the pictures and PDFs in them
- **Website tracking** that you host yourself
- **Search, categories and a bin**, to find, group and restore what you make
- **Users** with roles, passkeys and a two-step login
- **An API** with OAuth, and **plugins** that add screens, blocks, steps and more

Vocator is in English and Dutch.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="website/public/screens/campaign-dark.webp" />
  <img src="website/public/screens/campaign-light.webp" width="880" alt="A live campaign for an open day. 62 people wait until 21 January for the next email." />
</picture>

## Install

You need Docker with Compose. In a new folder, a script asks a few questions and writes the files:

```bash
mkdir vocator && cd vocator
curl -fsSL https://raw.githubusercontent.com/bastolen/vocator/production/install.sh | sh
docker compose run --rm app vocator database:migrate
docker compose up --detach --wait
```

Open http://localhost:4000 and make your own account right away, because the first visitor becomes the
administrator. Then add the lines in `crontab.txt` to your crontab, or segments, campaigns and broadcasts do not run by
themselves. The [quick start](docs/src/content/docs/install/quick-start.md) explains every step.

## Documentation

- **Install:** [quick start](docs/src/content/docs/install/quick-start.md), [setup](docs/src/content/docs/install/setup.md), [settings](docs/src/content/docs/install/settings.md), [commands](docs/src/content/docs/install/commands.md), [your own domain](docs/src/content/docs/install/domain.md), [upgrading](docs/src/content/docs/install/upgrade.md) and [backups](docs/src/content/docs/install/backup.md)
- **Use:** [contacts](docs/src/content/docs/use/contacts.md), [segments](docs/src/content/docs/use/segments.md), [scores](docs/src/content/docs/use/scores.md), [emails](docs/src/content/docs/use/emails.md), [campaigns](docs/src/content/docs/use/campaigns.md), [forms](docs/src/content/docs/use/forms.md), [landing pages](docs/src/content/docs/use/pages.md), [the library](docs/src/content/docs/use/library.md), [website tracking](docs/src/content/docs/use/website-tracking.md), [categories](docs/src/content/docs/use/categories.md), [the bin](docs/src/content/docs/use/bin.md), [find anything](docs/src/content/docs/use/find-anything.md), [users](docs/src/content/docs/use/users.md) and [roles](docs/src/content/docs/use/roles.md)
- **API:** [start with the API](docs/src/content/docs/api/start.md) and [OAuth](docs/src/content/docs/api/oauth.md)
- **Plugins:** [add one](docs/src/content/docs/plugins/add.md) and [make your own](docs/src/content/docs/plugins/make.md)
- **Develop:** [run the code](docs/src/content/docs/develop/start.md) and [find your way in it](docs/src/content/docs/develop/structure.md)

`pnpm run docs` shows all of it as a website, with search.

## Contributing

Contributions are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to help, and everyone
follows the [Code of Conduct](CODE_OF_CONDUCT.md). Found a security problem? Report it privately, as
the [security policy](SECURITY.md) describes.

## Licence

[GPL-3.0-or-later](LICENSE), with an [exception for plugins](PLUGIN_EXCEPTION.md): they can have any licence, also a
closed or paid one. The Vocator name and logo are not part of it, see [NOTICE](NOTICE).
