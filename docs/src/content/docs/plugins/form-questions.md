---
title: Questions for forms
description: Add your own kind of question to forms.
sidebar:
  order: 7
---

A plugin can add questions to the [form builder](../use/forms.md). They are in the list of questions and in its search,
under the title of your plugin. Vocator does the title, the help text, required, the contact field, the dragging, the
keyboard and undo. You make the part below the title, in three places.
[examples/hello](https://github.com/bastolen/vocator/tree/main/examples/hello) has a question that you can copy.

:::note
Visitors cannot fill in forms yet. What a plugin does with their answer comes together with that.
:::

## The name

```json title="package.json"
"vocator": {
  "id": "courses",
  "title": "Courses",
  "questions": [
    { "key": "level", "title": "Level", "titles": { "nl": "Niveau" }, "base": "number" }
  ]
}
```

`base` is the kind of answer: `text`, `long-text`, `number`, `date`, `date-time`, `yes-no`, `choice`, `choices`, `email`,
`phone` or `url`. It decides which contact fields the answer can go to.

With `"permission": "view"`, only people with that [permission](permissions.md) of your plugin see it in the list.
Everyone who can edit forms can still move or delete a question that is in a form.

## In the builder

```tsx title="src/screen.tsx"
import { GaugeIcon } from '@phosphor-icons/react'
import type { FormQuestionScreen } from '@vocator/plugin-kit/screen'
import { Field } from '@vocator/ui-kit'

const level: FormQuestionScreen<{ highest: string }> = {
  icon: GaugeIcon,
  start: { highest: '' },
  Show: ({ settings }) => <span>1 to 5: {settings.highest}</span>,
  Settings: ({ settings, onChange }) => (
    <Field
      label="What 5 means"
      value={settings.highest}
      onChange={({ target }) => onChange({ highest: target.value })}
    />
  ),
}

export const formQuestions = { level }
```

| Part | What it is for |
| --- | --- |
| `icon` | An icon from [Phosphor](https://phosphoricons.com), for the list |
| `start` | The settings of a new question. They can be anything that fits in JSON, up to 50,000 characters |
| `Show` | The part below the title. Nobody can fill it in here, so leave out buttons and fields. A form is always light |
| `Settings` | The fields next to the form. Leave it out when there is nothing to choose |

## On the server

```ts title="src/server.ts"
const plugin: ServerPlugin = ({ addFormQuestion }) => {
  addFormQuestion('level', {
    settings: z.object({ highest: z.string() }),
    findProblems: ({ highest }) =>
      highest ? [] : [{ text: 'say what 5 means.', texts: { nl: 'schrijf wat 5 betekent.' } }],
  })
}
```

| Part | What it is for |
| --- | --- |
| `settings` | Checks what is stored, such as with [Zod](https://zod.dev). It also has to accept a question that is not finished |
| `findProblems` | What someone still has to do. Until then, nobody can publish the form |

:::caution
When you change the settings in a new version of your plugin, keep accepting the old ones. They are in forms that people
made before.
:::

Without your plugin, the question stays in its place with the name of the plugin. People can move or delete it, and they
have to delete it before they publish.
