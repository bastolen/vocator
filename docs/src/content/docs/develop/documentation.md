---
title: Write documentation
description: Where the documentation is and how to change it.
sidebar:
  order: 4
---

These pages are Markdown files in `docs/src/content/docs`, so you can read them on GitHub as well. The
site is made with [Starlight](https://starlight.astro.build).

```bash
pnpm docs
```

The site is now at http://localhost:4110. **Edit page** under a page leads to its file.

- A change to Vocator and to its documentation go in the same pull request.
- Every folder is a part of the menu. A new page appears by itself, in the order in its front matter.
- Link to another page as a file, such as `../use/roles.md#make-a-role`. That works on GitHub and on
  the site. A link to a page or heading that does not exist stops the build.
- Use the words that people see on the screen, in **bold**.
- Say something in one place, and link to it from the others.

`pnpm build:docs` builds the site with Storybook in it, in `docs/dist`.
