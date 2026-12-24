---
title: Email blocks and patterns
description: Add your own blocks and patterns to the email editor.
sidebar:
  order: 7
---

A plugin can add blocks to the [email editor](../use/emails.md). They are in the list of blocks and in its search,
under the title of your plugin. Vocator does the dragging, the keyboard, undo, duplicating, columns and patterns,
and the colors, text and space that someone can choose for a block. You make the block itself, in three places.
[examples/hello](https://github.com/bastolen/vocator/tree/main/examples/hello) has a block that you can copy.

## The name

```json title="package.json"
"vocator": {
  "id": "courses",
  "title": "Courses",
  "blocks": [{ "key": "course", "title": "Course", "titles": { "nl": "Cursus" } }]
}
```

With `"permission": "view"`, only people with that [permission](permissions.md) of your plugin see it in the list.
Everyone who can edit emails can still move or delete a block that is in an email.

## In the editor

```tsx title="src/screen.tsx"
import { GraduationCapIcon } from '@phosphor-icons/react'
import type { EmailBlockScreen } from '@vocator/plugin-kit/screen'
import { Field } from '@vocator/ui-kit'

const course: EmailBlockScreen<{ name: string }> = {
  icon: GraduationCapIcon,
  start: { name: '' },
  Look: ({ settings }) => <strong>{settings.name || 'Course'}</strong>,
  Settings: ({ settings, onChange }) => (
    <Field
      label="Name"
      value={settings.name}
      onChange={({ target }) => onChange({ name: target.value })}
    />
  ),
}

export const emailBlocks = { course }
```

| Part | What it is for |
| --- | --- |
| `icon` | An icon from [Phosphor](https://phosphoricons.com), for the list |
| `start` | The settings of a new block. They can be anything that fits in JSON, up to 50,000 characters |
| `Look` | How the block looks in the email. Leave out buttons and fields. `look` has the colors, font and align that apply |
| `Settings` | The fields next to the email. Leave it out when there is nothing to choose |

`MergeTextField` of the UI kit is a text with personal fields, such as a first name.

## In the email

```ts title="src/server.ts"
const plugin: ServerPlugin = ({ addEmailBlock }) => {
  addEmailBlock('course', {
    settings: z.object({ name: z.string() }),
    findProblems: ({ name }) =>
      name ? [] : [{ text: 'write a name.', texts: { nl: 'schrijf een naam.' } }],
    draw: ({ name }, { text }) => ({
      tagName: 'mj-text',
      content: `<strong>${text(name)}</strong>`,
    }),
    plain: ({ name }, { text }) => text(name),
  })
}
```

| Part | What it is for |
| --- | --- |
| `settings` | Checks what is stored, such as with [Zod](https://zod.dev). It also has to accept a block that is not finished |
| `findProblems` | What someone still has to do. Until then, nobody can publish the email |
| `draw` | One or more elements of [MJML](https://documentation.mjml.io) that can be in a column |
| `plain` | The same in the version of the email that is only text |
| `components` | MJML components of your own, to use in `draw` |

Put everything that someone wrote in the HTML with `text`, and every address in an `href` with `link`. They make it
safe. `text` also fills in the personal fields. The attributes of an element are always safe.

:::caution
When you change the settings in a new version of your plugin, keep accepting the old ones. They are in emails that
people made before.
:::

## Patterns

A plugin can also bring [patterns](../use/patterns.md): a few blocks that people insert together, and then change as they
like.

```ts title="src/server.ts"
addEmailPattern('new-course', {
  format: 3,
  name: 'New course',
  names: { nl: 'Nieuwe cursus' },
  category: 'Courses',
  categories: { nl: 'Cursussen' },
  blocks: [
    { type: 'heading', level: 2, text: [{ type: 'text', text: 'New this month' }] },
    { type: 'plugin', block: 'course', settings: { name: '' } },
  ],
})
```

The blocks are written as in [a theme](../develop/themes.md#patterns). The colors can be the ones that every theme has. A
pattern of a plugin has no pictures, but an image block can be empty for people to fill in. When something is
wrong in a pattern, the plugin does not start and the page **Plugins** says what it is.

## When something is wrong

- When `draw` or `plain` fails, or makes MJML that is not right, the editor says so at the block. The preview shows
  the rest of the email, and nobody can publish it.
- Without your plugin, the block stays in its place with the name of the plugin. People can move or delete
  it, and they have to delete it before they publish.
- Emails that are published stay as they are.
