---
title: Make a theme
description: What is in a theme file, for designers.
sidebar:
  order: 5
---

A theme is one zip file with settings, templates and pictures. It never has JavaScript or other code. You
do not have to be able to program, but you do write some [JSON](https://www.json.org).

| File               | What it is                                                  |
| ------------------ | ----------------------------------------------------------- |
| `theme.json`       | The colours, fonts, sizes and styles. Every theme needs it  |
| `theme.css`        | CSS for what the settings cannot do                         |
| `templates/*.json` | Emails to start from                                        |
| `patterns/*.json`  | Parts of an email to insert                                 |
| `pictures/*`       | Pictures for the templates and patterns, in JPG, PNG or GIF |

Start with the theme in
[`examples/theme`](https://github.com/bastolen/vocator/tree/main/examples/theme), or choose
**Download the file** at the look of Vocator in **Settings**, under **Themes**. Change what you want, pack
the files as a zip and [upload it](../use/themes.md). You can pack the folder itself or what is in it.
Vocator skips the extra files that a Mac or Windows adds.

A plugin can also [bring themes](../plugins/themes.md), without a zip.

## theme.json

```json
{
  "format": 1,
  "name": "Meadow",
  "names": { "nl": "Weide" },
  "colors": [{ "key": "main", "name": "Forest", "names": { "nl": "Bos" }, "value": "#1f5c45" }],
  "fonts": [
    { "key": "lora", "name": "Lora", "stack": "Lora, Georgia, serif", "fallback": "georgia" }
  ],
  "sizes": { "s": 14, "m": 17, "l": 21, "xl": 32 },
  "style": { "color": "text", "font": "lora", "fontSize": "m" },
  "classes": [{ "key": "note", "name": "Note" }]
}
```

| Key       | What it is                                                                             |
| --------- | -------------------------------------------------------------------------------------- |
| `format`  | Always `1`                                                                             |
| `name`    | What people see. Two themes cannot have the same name                                  |
| `names`   | The name in other languages. Colours and classes can have it too. You can leave it out |
| `colors`  | At most 40 colours. The `value` is `#` with six letters or numbers                     |
| `fonts`   | At most 20 fonts. `[]` when you only use standard ones                                 |
| `sizes`   | The font sizes S, M, L and XL, in pixels from 8 to 96                                  |
| `style`   | How an email looks when nobody changes anything                                        |
| `classes` | Classes from `theme.css` that people can choose for a block. You can leave it out      |
| `forms`   | Where a [form](#forms) looks different from an email. You can leave it out             |

A `key` is the name that the rest of the theme uses. It has small letters, numbers and dashes, and
starts with a letter.

### Colours

Every theme has these colours, so an email keeps working when it gets another theme. You can add your own.

| Key          | For                         |
| ------------ | --------------------------- |
| `main`       | Buttons and what stands out |
| `on-main`    | Text on the main colour     |
| `text`       | Normal text                 |
| `muted`      | Text that is less important |
| `background` | Around the email            |
| `content`    | Behind the text             |
| `line`       | Lines                       |

Make sure that people can read it: a contrast of at least 4.5 to 1 between text and what is behind it.

### Fonts

The standard fonts are always there: `arial`, `georgia`, `verdana`, `tahoma`, `times`, `courier` and
`trebuchet`. Most email programs do not show other fonts. So a font of your own has one of these as its
`fallback`. The `stack` is what CSS calls `font-family`.

### Style

Everything here can be left out. A colour is the key of a colour, or a value such as `#1f5c45`. A font size
is `s`, `m`, `l`, `xl` or a number of pixels.

| Key                                        | Value                                                                                                               |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| `color`, `linkColor`                       | The colour of text and links                                                                                        |
| `background`, `contentBackground`          | The colour around the email and behind the text                                                                     |
| `font`, `fontSize`                         | A font and a font size                                                                                              |
| `lineHeight`                               | From 1 to 3 times the font size                                                                                     |
| `letterSpacing`                            | From -2 to 20 pixels                                                                                                |
| `bold`, `italic`, `underline`, `uppercase` | `true` or `false`                                                                                                   |
| `align`                                    | `start`, `center` or `end`                                                                                          |
| `width`                                    | The width of the email, from 320 to 900 pixels. A landing page has a width of its own                               |
| `padding`                                  | `top`, `end`, `bottom` and `start`, each from 0 to 200 pixels                                                       |
| `border`                                   | `width` from 0 to 8, `style` (`solid`, `dashed` or `dotted`) and `color`                                            |
| `borderRadius`                             | From 0 to 100 pixels                                                                                                |
| `headings`                                 | A `font` for all of them. For each level, `"1"` to `"6"`: `color`, `fontSize`, `lineHeight`, `bold` and `uppercase` |
| `buttons`                                  | `font`, `color` and `background`                                                                                    |

`start` is left in English and right in Arabic, and `end` is the other side.

### Forms

A form uses the same colours, font, sizes and buttons. You do not have to add anything, so a theme for emails also works
for forms. With `forms` you change only that part:

```json
"forms": {
  "box": { "background": "content", "border": { "width": 1, "style": "solid", "color": "line" }, "borderRadius": 16 },
  "fields": { "background": "#ffffff", "color": "text", "borderColor": "muted", "borderRadius": 8 },
  "buttons": { "background": "main", "color": "on-main", "borderRadius": 99 }
}
```

`box` is around the whole form. Vocator makes a colour a little stronger when people could not read a text or find a field
with it. `theme.css` does not count for forms.

## theme.css

The CSS cannot load anything from another website, so `@import` and `url()` are refused. A class that
people may choose for a block is also in `classes` in `theme.json`.

## Templates

Each file in `templates` is one email. The name of the file is what people see: `thank-you.json` becomes
“Thank you”. The two templates in the example show the blocks that you can use. Vocator gives each block
its `id`, so you can leave that out.

- A link is a full address, such as `https://example.com`. It can also be empty, for people to fill in.
- The styles can only use colours and fonts of the theme.
- A template cannot be written in MJML.
- People choose a template by its name and a small preview of the top. So put what makes it different there.

A picture has its path in the zip, such as `"picture": "pictures/header.png"`.

## Patterns

Each file in `patterns` is one [pattern](../use/patterns.md): a few blocks that people insert in an email with your
theme. The blocks are written as in a template, with the same rules.

```json title="patterns/note.json"
{
  "format": 3,
  "name": "Note",
  "names": { "nl": "Notitie" },
  "category": "Call to action",
  "categories": { "nl": "Oproepen" },
  "blocks": [
    {
      "type": "text",
      "lines": [{ "text": [{ "type": "text", "text": "We are open on Saturday." }] }]
    }
  ]
}
```

Patterns with the same `category` are together, also with those that people made themselves. You can leave out
`category`, `names` and `categories`. A pattern cannot be synced.

## Limits

- The zip is at most 20 MB, and 40 MB when it is unpacked.
- There are at most 200 files in it. A picture is at most 10 MB, and the other files at most 1 MB each.
- There is no password on the zip, and there are no links to other files in it.
- Only the files above are in it. Vocator refuses a theme with something else in it.

When something is wrong, Vocator says in which file and at which key. It shows up to 20 mistakes at once.
