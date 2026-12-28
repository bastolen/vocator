import type { CampaignStep } from '@vocator/plugin-kit/server'
import { z } from 'zod'

/** A step for campaigns that greets the contact. It is not finished while someone still writes. */
const Settings = z.object({ words: z.string().max(100).default('') })

export const greetStep: CampaignStep<z.infer<typeof Settings>> = {
  settings: Settings,

  // Vocator shows this at the step when someone checks the campaign.
  findProblems: ({ words }) =>
    words.trim()
      ? []
      : [{ text: 'Write what to say.', texts: { nl: 'Schrijf wat je wilt zeggen.' } }],
}
