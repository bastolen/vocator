import type { FormQuestion } from '@vocator/plugin-kit/server'
import { z } from 'zod'

/** A question for forms, with an answer from 1 to 5. It is not finished while someone still writes. */
const Settings = z.object({
  /** What 1 and 5 mean. */
  low: z.string().max(100).default(''),
  high: z.string().max(100).default(''),
})

export const scaleQuestion: FormQuestion<z.infer<typeof Settings>> = {
  settings: Settings,

  // Nobody can publish the form while there is one of these.
  findProblems: ({ low, high }) =>
    low.trim() && high.trim()
      ? []
      : [{ text: 'say what 1 and 5 mean.', texts: { nl: 'schrijf wat 1 en 5 betekenen.' } }],
}
