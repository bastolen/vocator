---
title: Steps for campaigns
description: Add your own kind of step to campaigns.
sidebar:
  order: 7
---

A plugin can add steps to [campaigns](../use/campaigns.md). They are next to the steps of Vocator, which work in the same
way. Vocator does the name of a step, when it happens, the dragging, the keyboard and undo.
[examples/hello](https://github.com/bastolen/vocator/tree/main/examples/hello) has a step that you can copy.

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
import { GraduationCapIcon } from '@phosphor-icons/react';
import type { CampaignStepScreen } from '@vocator/plugin-kit/screen';
import { Field } from '@vocator/ui-kit';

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
};

export const campaignSteps = { enroll };
```

| Part       | What it is for                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------ |
| `icon`     | An icon from [Phosphor](https://phosphoricons.com)                                                     |
| `start`    | The settings of a new step. They can be anything that fits in JSON, up to 50,000 characters            |
| `look`     | `tile` for a small step that does nothing for a person itself, such as waiting. Otherwise leave it out |
| `paths`    | For a step that splits, see [Paths](#paths)                                                            |
| `title`    | What the step is called until someone gives it a name                                                  |
| `Settings` | The fields next to the canvas. Leave it out when there is nothing to choose                            |

`title`, `paths` and `Settings` also get `tools`:

| Part                 | What it is for                                                                                                                                                                                 |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fields`             | What the step can use, with an `id`, a `title` and a `type`: what came with the start, such as `entry:course` for an answer of the form, and the fields of the contact, such as `contact:city` |
| `emails`             | Every email, with its `id`, its `name` and whether it is `published`                                                                                                                           |
| `language`, `locale` | The language of the person, and how they write dates and numbers                                                                                                                               |

## On the server

```ts title="src/server.ts"
const plugin: ServerPlugin = ({ addCampaignStep }) => {
  addCampaignStep('enroll', {
    settings: z.object({ course: z.string() }),
    findProblems: ({ course }) =>
      course ? [] : [{ text: 'Choose a course.', texts: { nl: 'Kies een cursus.' } }],
    async run({ course }, { contactId, key }) {
      await courses.enroll({ course, contact: contactId, reference: key });
    },
  });
};
```

| Part           | What it is for                                                                                                                                                        |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `settings`     | Checks what is stored, such as with [Zod](https://zod.dev). It also has to accept a step that is not finished                                                         |
| `run`          | What the step does for one contact, see [For a contact](#for-a-contact)                                                                                               |
| `test`         | What the step would do, see [In a test](#in-a-test)                                                                                                                   |
| `findProblems` | What someone still has to do. It gets `db` and the same `fields` as on the screen                                                                                     |
| `paths`        | For a step that splits, see [Paths](#paths)                                                                                                                           |
| `uses`         | The emails, forms, segments, contact fields and other campaigns that the step needs, such as `[{ type: 'email', id }]`. Vocator then warns before someone deletes one |

:::caution
When you change the settings in a new version of your plugin, keep accepting the old ones. They are in campaigns that
people made before.
:::

## For a contact

The command [`campaign:run`](../install/commands.md#do-the-steps-of-campaigns) calls `run` when it is the turn of someone.
It gets the settings and:

| Part        | What it is for                                                                                                                    |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `db`        | The database                                                                                                                      |
| `contactId` | Who it is                                                                                                                         |
| `campaign`  | The `id` and the `name` of the campaign                                                                                           |
| `values`    | What came with the start, as it was then, such as `entry:course` or `segment:name`. It is empty for someone who was added by hand |
| `key`       | A text that is different for each step of each person                                                                             |

When `run` throws an error, Vocator tries again later, for a day at most. When a server stops halfway, `run` can happen
twice for the same person. Give the `key` to another system, so that it does something only once. Without `run`, people go
right on to the next step.

## Send something to another system

Use `callSystem` when your step sends data to an address that someone filled in:

```ts title="src/server.ts"
const { status, content } = await callSystem({
  address: 'https://shop.example.com/orders',
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
  content: JSON.stringify({ course }),
});
```

It only sends to the [hosts that an administrator allows](../use/campaigns.md#allowed-hosts), so tell people which host to add. It
never follows a redirect. When there is no answer within ten seconds or
the host is not allowed, it throws an error, and Vocator tries the step again later. Any status is an answer, so check
it yourself. You get `callSystem` in the same place as `db`, so routes and commands can use it too.

In [test mode](make.md#test-mode) it sends nothing and throws an error. You do not have to catch it: the contact goes on,
at a step with paths along the last one, and the timeline says that nothing was sent.

## In a test

Someone can [test a campaign with one person](../use/campaigns.md#test-with-one-person). Vocator then never calls `run`. Add
`test` to say what the step would do. It gets the same as `run`, and gives a `text`, with other languages in `texts`:

```ts title="src/server.ts"
test: async ({ course }) => ({
  text: `Signs up for ${course}`,
  texts: { nl: `Schrijft in voor ${course}` },
}),
```

Change nothing here, and tell other systems nothing. Everyone who works on campaigns can read the text, so leave out what is
sensitive. A step that splits can also give the `path`. Without it, whoever tests chooses one. Without `test`, the test says
that the plugin does nothing.

## Paths

A step can split, like **Split on data** does. Then `paths` says which paths come after it, from one to ten. On the
screen, each one also has a title:

```tsx title="src/screen.tsx"
paths: ({ courses }) => [
  ...courses.map(({ id, name }) => ({ id, title: name })),
  { id: 'else', title: 'Another course' },
],
```

On the server, it only gives the ids, in the same order:

```ts title="src/server.ts"
paths: ({ courses }) => [...courses.map(({ id }) => id), 'else'],
```

`run` says which path someone takes, with `return { path: 'else' }`. A step that splits needs `run`.

An id has letters, numbers, `-` and `_`, up to 40 of them. Keep the id of a path the same when someone changes its name,
because the steps on it belong to that id. A path that is not there any more goes away with its steps.

Without your plugin, the step stays in its place with the name of the plugin. People can move or remove it.
