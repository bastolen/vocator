import { z } from 'zod';

import type { FormQuestion } from '@vocator/plugin-kit/server';

/** The choices are written by whoever makes the form, one on each line. */
const Settings = z.object({ choices: z.string().max(1000).default('') });

const listOf = (choices: string) => [
  ...new Set(
    choices
      .split('\n')
      .map((choice) => choice.trim())
      .filter(Boolean),
  ),
];

/** A question with more answers at once, so it needs `read`. */
export const colorsQuestion: FormQuestion<z.infer<typeof Settings>> = {
  settings: Settings,
  findProblems: ({ choices }) =>
    listOf(choices).length > 1
      ? []
      : [{ text: 'write two or more choices.', texts: { nl: 'schrijf twee of meer keuzes.' } }],
  draw({ choices }, { name, id, attributes, sent, text }) {
    const options = listOf(choices).map(
      (choice) =>
        `<option value="${text(choice)}" ${sent.includes(choice) ? 'selected' : ''}>${text(choice)}</option>`,
    );
    return `<select multiple id="${id}" name="${name}" ${attributes}
      style="width:100%;padding:8px;font:inherit">${options.join('')}</select>`;
  },
  read(sent, { choices }) {
    const known = listOf(choices);
    if (sent.some((choice) => !known.includes(choice))) {
      throw new Error('This is not one of the choices.');
    }
    return sent.length ? sent : null;
  },
};
