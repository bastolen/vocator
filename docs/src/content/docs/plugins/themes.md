---
title: Themes
description: Bring themes with their templates in a plugin.
sidebar:
  order: 7
---

A plugin can bring [themes](../use/themes.md), with templates, patterns and pictures. It needs no code for that, so a
plugin can also be only themes.

Put each theme in a folder of its own in `themes`, with the same files as in
[a theme that people upload](../develop/themes.md):

```text
my-plugin
├── package.json
└── themes
    └── harbor
        ├── theme.json
        ├── theme.css
        ├── templates
        │   └── welcome-aboard.json
        ├── patterns
        │   └── opening-hours.json
        └── pictures
            └── boat.png
```

Add the folder to `files` in `package.json`, or npm leaves it out:

```json title="package.json"
"files": ["dist", "themes"]
```

The name of the folder has small letters, numbers and dashes, and starts with a letter. Vocator knows the theme by it, so
do not change it later. People see the `name` in `theme.json`.
[`examples/hello`](https://github.com/bastolen/vocator/tree/main/examples/hello/themes/harbor) has a theme to start from.

## What people can do with it

The theme is with the others in **Settings**, under **Themes**, and people choose it for emails, landing pages and forms.
They can make it the theme for everything new and download it as a zip, but not replace or delete it.

## A new version

Vocator looks at the themes when it starts. When a file is different, the theme is replaced:

- Drafts follow the new theme.
- Published versions, and emails made from a template, keep what they have.

When a theme or the whole plugin is gone, nobody can choose the theme any more, and what uses it keeps its look. If it was
the theme for everything new, that gets the look of Vocator again. Install the plugin again and the theme is back.

## When something is wrong

Vocator checks a theme in the same way as an upload, with the same [limits](../develop/themes.md#limits). When something
is wrong, the plugin does not start, and the page **Plugins** says in which theme and file. A theme from an earlier
version stays as it was. Two themes cannot have the same name, also when someone uploaded the other one.
