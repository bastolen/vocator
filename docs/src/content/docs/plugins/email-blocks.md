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

A block is only for emails, unless you say that it can also be on [landing pages](page-blocks.md).

## In the editor

```tsx title="src/screen.tsx"
import { GraduationCapIcon } from '@phosphor-icons/react';
import type { EmailBlockScreen } from '@vocator/plugin-kit/screen';
import { Field } from '@vocator/ui-kit';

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
};

export const emailBlocks = { course };
```

| Part       | What it is for                                                                                                   |
| ---------- | ---------------------------------------------------------------------------------------------------------------- |
| `icon`     | An icon from [Phosphor](https://phosphoricons.com), for the list                                                 |
| `start`    | The settings of a new block. They can be anything that fits in JSON, up to 50,000 characters                     |
| `Look`     | How the block looks in the email. Leave out buttons and fields. `look` has the colors, font and align that apply |
| `Settings` | The fields next to the email. Leave it out when there is nothing to choose                                       |

`MergeTextField` of the UI kit is a text with merge tags, such as a first name. Give it the fields that people can
choose:

```tsx title="src/screen.tsx"
import { useMergeFields } from '@vocator/plugin-kit/screen';

const fields = useMergeFields();
return <MergeTextField label="Text" value={text} onChange={onText} fields={fields} />;
```

A field in the value has an id such as `contact:first_name`.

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
  });
};
```

| Part           | What it is for                                                                                                 |
| -------------- | -------------------------------------------------------------------------------------------------------------- |
| `settings`     | Checks what is stored, such as with [Zod](https://zod.dev). It also has to accept a block that is not finished |
| `findProblems` | What someone still has to do. Until then, nobody can publish the email                                         |
| `draw`         | One or more elements of [MJML](https://documentation.mjml.io) that can be in a column                          |
| `plain`        | The same in the version of the email that is only text                                                         |
| `components`   | MJML components of your own, to use in `draw`                                                                  |

Put everything that someone wrote in the HTML with `text`, and every address in an `href` with `link`. They make it
safe. `text` also fills in the merge tags. The attributes of an element are always safe.

:::caution
When you change the settings in a new version of your plugin, keep accepting the old ones. They are in emails that
people made before.
:::

## Merge tags

Emails can fill in [merge tags](../use/emails.md#merge-tags) from contacts, such as
`{{contact:first_name}}`. Your plugin can add a source of its own, such as a workshop:

```json title="package.json"
"vocator": {
  "id": "events",
  "title": "Events",
  "mergeSources": [
    {
      "key": "workshop",
      "title": "Workshop",
      "titles": { "nl": "Workshop" },
      "fields": [
        {
          "name": "title",
          "title": "Workshop title",
          "titles": { "nl": "Titel van de workshop" },
          "sample": "Wheel throwing"
        }
      ]
    }
  ]
}
```

People find **Workshop title** in the list under **Workshop**, and the tag is `{{workshop:title}}`. The `sample` is what the
preview and a test show for the made-up person. A key has small letters, numbers and `-`, and a name has small letters, numbers and `_`. Both
start with a letter. You cannot use `contact`, `email`, `entry`, `segment`, `start`, `event` or the key of another plugin.

With `"pages": true` next to the key, [landing pages](../use/pages.md#personal-pages) can use the source too. Everyone who
has the link from an email then sees the values, also when someone forwards it. So only do this for what is not
sensitive. Vocator asks your server again at every visit. After an error or two seconds, visitors see the words for when
it is empty.

When someone removes your plugin, emails keep the tag, and people read the words for when it is empty.

Your server says what they are for a contact:

```ts title="src/server.ts"
addMergeValues('workshop', async (db, contactId) => {
  const event = await db
    .selectFrom('eventsVisitors')
    .select('title')
    .where('contactId', '=', contactId)
    .orderBy('startsAt', 'desc')
    .limit(1)
    .executeTakeFirst();
  return { title: event?.title };
});
```

Give text that is ready to read, so write a date or an amount as people see it. Without a value, the email has the
words for when it is empty. Vocator makes everything safe for HTML and links.

It runs right before an email goes out and for the preview of a contact, and only for an email that uses your source.
After an error or ten seconds, the email waits and Vocator tries again.

:::caution
Everyone who may see emails and this contact can see these values in the preview. So do not give anything that needs
another permission.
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
});
```

The blocks are written as in [a theme](../develop/themes.md#patterns). The colors can be the ones that every theme has. A
pattern that you add this way has no pictures, but an image block can be empty for people to fill in. The patterns in
a [theme of your plugin](themes.md) can have them. When something is
wrong in a pattern, the plugin does not start and the page **Plugins** says what it is.

## When something is wrong

- When `draw` or `plain` fails, or makes MJML that is not right, the editor says so at the block. The preview shows
  the rest of the email, and nobody can publish it.
- Without your plugin, the block stays in its place with the name of the plugin. People can move or delete
  it, and they have to delete it before they publish.
- Emails that are published stay as they are.
