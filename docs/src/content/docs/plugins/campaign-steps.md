---
title: Steps for campaigns
description: Add your own kind of step to campaigns.
sidebar:
  order: 7
---

A plugin can add steps to [campaigns](../use/campaigns.md). They are next to the steps of Vocator, which work in the same
way. Vocator does the name of a step, when it happens, the dragging, the keyboard and undo.
[examples/hello](https://github.com/bastolen/vocator/tree/main/examples/hello) has a step that you can copy.

:::note
Campaigns cannot go live yet. What your step does for a contact gets a function of its own when they can.
:::

## The name

```json title="package.json"
"vocator": {
  "id": "courses",
  "title": "Courses",
  "campaignSteps": [
    { "key": "enroll", "title": "Enroll", "titles": { "nl": "Inschrijven" } }
  ]
}
```

With `"permission": "edit"`, only people with that [permission](permissions.md) of your plugin can add it. Everyone who can
edit campaigns can still move or remove a step that is in one.

## On the canvas

```tsx title="src/screen.tsx"
import { GraduationCapIcon } from '@phosphor-icons/react'
import type { CampaignStepScreen } from '@vocator/plugin-kit/screen'
import { Field } from '@vocator/ui-kit'

const enroll: CampaignStepScreen<{ course: string }> = {
  icon: GraduationCapIcon,
  start: { course: '' },
  title: ({ course }) => course,
  Settings: ({ settings, onChange }) => (
    <Field
      label="Course"
      value={settings.course}
      onChange={({ target }) => onChange({ course: target.value })}
    />
  ),
}

export const campaignSteps = { enroll }
```

| Part | What it is for |
| --- | --- |
| `icon` | An icon from [Phosphor](https://phosphoricons.com) |
| `start` | The settings of a new step. They can be anything that fits in JSON, up to 50,000 characters |
| `look` | `tile` for a small step that does nothing for a person itself, such as waiting. Otherwise leave it out |
| `title` | What the step is called until someone gives it a name |
| `Settings` | The fields next to the canvas. Leave it out when there is nothing to choose |

`title` and `Settings` also get `tools`:

| Part | What it is for |
| --- | --- |
| `fields` | What the step can use, with an `id`, a `title` and a `type`: the answers of the form, such as `entry:course`, and the fields of the contact, such as `contact:city` |
| `emails` | Every email, with its `id`, its `name` and whether it is `published` |
| `language`, `locale` | The language of the person, and how they write dates and numbers |

## On the server

```ts title="src/server.ts"
const plugin: ServerPlugin = ({ addCampaignStep }) => {
  addCampaignStep('enroll', {
    settings: z.object({ course: z.string() }),
    findProblems: ({ course }) =>
      course ? [] : [{ text: 'Choose a course.', texts: { nl: 'Kies een cursus.' } }],
  })
}
```

| Part | What it is for |
| --- | --- |
| `settings` | Checks what is stored, such as with [Zod](https://zod.dev). It also has to accept a step that is not finished |
| `findProblems` | What someone still has to do. It gets `db` and the same `fields` as on the screen |
| `uses` | The emails, forms and contact fields that the step needs, such as `[{ type: 'email', id }]`. Vocator then warns before someone deletes one |

:::caution
When you change the settings in a new version of your plugin, keep accepting the old ones. They are in campaigns that
people made before.
:::

Without your plugin, the step stays in its place with the name of the plugin. People can move or remove it.
