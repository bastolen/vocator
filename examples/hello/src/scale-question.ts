import { z } from 'zod';

import type { FormQuestion } from '@vocator/plugin-kit/server';

/** A question for forms, with an answer from 1 to 5. It is not finished while someone still writes. */
const Settings = z.object({
  /** What 1 and 5 mean. */
  low: z.string().max(100).default(''),
  high: z.string().max(100).default(''),
});

export const scaleQuestion: FormQuestion<z.infer<typeof Settings>> = {
  settings: Settings,

  // Nobody can publish the form while there is one of these.
  findProblems: ({ low, high }) =>
    low.trim() && high.trim()
      ? []
      : [{ text: 'say what 1 and 5 mean.', texts: { nl: 'schrijf wat 1 en 5 betekenen.' } }],

  // Radio buttons work without JavaScript. The answer is the number, because the base is `number`.
  draw({ low, high }, { name, id, attributes, sent, text }) {
    const steps = [1, 2, 3, 4, 5].map(
      (step) =>
        `<label style="flex:1;padding:8px 0;border:1px solid #957886;border-radius:8px;text-align:center">
          <input type="radio" id="${id}-${step}" name="${name}" value="${step}" ${attributes} ${
            sent[0] === String(step) ? 'checked' : ''
          }><br>${step}</label>`,
    );
    return `<div id="${id}" style="display:flex;gap:8px">${steps.join('')}</div>
      <div style="display:flex;justify-content:space-between;gap:16px;font-size:14px">
        <span>${text(low)}</span><span>${text(high)}</span>
      </div>`;
  },
};
