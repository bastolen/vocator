---
title: Questions, spam checks and ways to place forms
description: Add your own kind of question to forms, your own check for spam, or another way to place a form.
sidebar:
  order: 7
---

A plugin can add questions to the [form builder](../use/forms.md). They are in the list of questions and in its search,
under the title of your plugin. Vocator does the title, the help text, required, the contact field, the dragging, the
keyboard and undo. You make the part below the title, in three places.
[examples/hello](https://github.com/bastolen/vocator/tree/main/examples/hello) has a question that you can copy.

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
import { GaugeIcon } from '@phosphor-icons/react';
import type { FormQuestionScreen } from '@vocator/plugin-kit/screen';
import { Field } from '@vocator/ui-kit';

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
};

export const formQuestions = { level };
```

| Part       | What it is for                                                                                                                                       |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `icon`     | An icon from [Phosphor](https://phosphoricons.com), for the list                                                                                     |
| `start`    | The settings of a new question. They can be anything that fits in JSON, up to 50,000 characters                                                      |
| `Show`     | The part below the title. Nobody can fill it in here, so leave out buttons and fields. The colors are those of the theme, such as `var(--vf-accent)` |
| `Settings` | The fields next to the form. Leave it out when there is nothing to choose                                                                            |

## On the server

```ts title="src/server.ts"
const plugin: ServerPlugin = ({ addFormQuestion }) => {
  addFormQuestion('level', {
    settings: z.object({ highest: z.string() }),
    findProblems: ({ highest }) =>
      highest ? [] : [{ text: 'say what 5 means.', texts: { nl: 'schrijf wat 5 betekent.' } }],
    draw: ({ highest }, { name, id, attributes, sent, text }) =>
      `<input type="number" min="1" max="5" id="${id}" name="${name}" value="${text(sent[0] ?? '')}" ${attributes}>
       <small>5: ${text(highest)}</small>`,
    read: ([sent = '']) => {
      if (!sent) return null;
      const level = Number(sent);
      if (![1, 2, 3, 4, 5].includes(level)) throw new Error('Choose 1 to 5.');
      return level;
    },
  });
};
```

| Part           | What it is for                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `settings`     | Checks what is stored, such as with [Zod](https://zod.dev). It also has to accept a question that is not finished                                                   |
| `findProblems` | What someone still has to do. Until then, nobody can publish the form                                                                                               |
| `draw`         | The part below the title for visitors, as HTML                                                                                                                      |
| `read`         | Makes the answer of what the browser sent, or `null` when it is empty. Throw an error when it is not right. Without it, Vocator reads the first value by the `base` |

`draw` gets:

| Part         | What it is for                                                                                  |
| ------------ | ----------------------------------------------------------------------------------------------- |
| `name`       | The `name` of every field                                                                       |
| `id`         | The `id` of the field, or the start of it when there are more. The title points to it           |
| `attributes` | Put these on every field. They say that it is required, and connect the help text and the error |
| `sent`       | What someone filled in before, when another answer was not right                                |
| `text(…)`    | Makes a text safe for in HTML                                                                   |

People can use your question in a [condition](../use/forms.md#conditions), with the rules of its `base`. The browser and
the server both compare what the field sends, and not what `read` makes of it. So give every field the `name`, and send
values that fit the `base`: a number such as `4`, or a date such as `2026-05-01`. For `yes-no`, send nothing when the answer is no.

:::caution
Put everything that people wrote in the HTML with `text(…)`, also the settings. Scripts, and styles and pictures from
elsewhere, do not work in a form.
:::

:::caution
When you change the settings in a new version of your plugin, keep accepting the old ones. They are in forms that people
made before.
:::

Without your plugin, the question stays in its place with the name of the plugin. People can move or delete it, and they
have to delete it before they publish.

## Look for spam

A plugin can also look at each [entry](../use/form-entries.md#spam) before it goes to a contact.

```json title="package.json"
"vocator": {
  "spamChecks": [
    { "key": "links", "title": "Many links", "titles": { "nl": "Veel links" } }
  ]
}
```

```ts title="src/server.ts"
const plugin: ServerPlugin = ({ addSpamCheck }) => {
  addSpamCheck('links', ({ answers }) =>
    Object.values(answers).some((answer) => String(answer).split('https://').length > 3),
  );
};
```

Give `true` for spam. The entry then waits on the tab **Spam** with the title of your check. You get the `form`, the
`answers` by the name of the question, the IP `address`, the `page` and how many `seconds` someone took, when Vocator knows that. Answers for
sensitive contact fields are not in it.

Vocator only asks you when its own checks found nothing. It waits at most five seconds. When your check fails or takes
longer, the entry is not spam.

## A way to place a form

A plugin can add a tab under **Place on a website**, such as one with a code for your own kind of website. It comes after
the ways of Vocator, and only for a form that is published.

```json title="package.json"
"vocator": {
  "parts": [
    { "place": "form.place", "key": "shop", "title": "Web shop", "titles": { "nl": "Webwinkel" } }
  ]
}
```

```tsx title="src/screen.tsx"
import type { Parts } from '@vocator/plugin-kit/screen';
import { Code } from '@vocator/ui-kit';

export const parts: Parts = {
  shop: { Part: ({ form }) => <Code>{`[vocator form="${form.id}"]`}</Code> },
};
```

`form` has the `id`, the `name`, the `address` of the page with only the form, and the address of the `script`.

## The styles of a form

A theme gives a form its colors as CSS variables, so what `draw` makes can use them too: `--vf-text`, `--vf-muted`,
`--vf-accent`, `--vf-error`, `--vf-field-paper`, `--vf-field-line` and `--vf-field-corner`. Give a field the class
`vf-field` to make it look like the others. A form with the look of a website does not have the variables, so give each a
second choice: `var(--vf-accent, currentcolor)`.
