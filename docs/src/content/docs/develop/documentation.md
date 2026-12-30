---
title: Write documentation
description: Where the documentation is and how to change it.
sidebar:
  order: 4
---

These pages are Markdown files in `docs/src/content/docs`, so you can read them on GitHub as well. The
site is made with [Starlight](https://starlight.astro.build).

```bash
pnpm run docs
```

The site is now at http://localhost:4110. **Edit page** under a page leads to its file.

- A change to Vocator and to its documentation go in the same pull request.
- Every folder is a part of the menu. A new page appears by itself, in the order in its front matter.
- Link to another page as a file, such as `../use/roles.md#make-a-role`. That works on GitHub and on
  the site. A link to a page or heading that does not exist stops the build.
- Use the words that people see on the screen, in **bold**.
- The pages about the requests and the errors of the [API](../api/errors.mdx) are made from the code, so change them
  there.
- Say something in one place, and link to it from the others.

`pnpm docs:build` builds the site in `docs/dist`.

## The website vocator.app

The website is in `website`, and is made with [Astro](https://astro.build), like this documentation.
Its pages are in `website/src/pages`, and each part of a page is a component in `website/src/components`.

```bash
pnpm site
```

The website is now at http://localhost:4120.

- `pnpm site:build` builds it in `website/dist`. A link to a file, a heading or a page of this
  documentation that does not exist stops the build.
- It loads nothing from other websites and sets no cookies.
- The pictures of Vocator are in `website/public/screens`, for a computer and a phone, in light and dark.
