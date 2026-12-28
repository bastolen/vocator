import {
  campaignLimits,
  CampaignStepSchema,
  type CampaignStep,
} from '../../../server/src/campaign-content.ts'
import { newId } from '../emails/draft.ts'
import type { StepKind } from './steps.tsx'

/** Everything that changes the order of steps. It knows nothing of the screen. */

export const newStep = ({ type, title, pluginName, screen }: StepKind): CampaignStep => ({
  ...{ id: newId(), type, settings: structuredClone(screen!.start) },
  ...(pluginName && { kind: title, pluginName }),
})

export const isFull = (steps: CampaignStep[]) => steps.length >= campaignLimits.steps

export const insert = (steps: CampaignStep[], index: number, step: CampaignStep) =>
  isFull(steps) ? steps : steps.toSpliced(index, 0, step)

/** `index` is the place between the steps as they are now. */
export function moveTo(steps: CampaignStep[], id: string, index: number) {
  const from = steps.findIndex((step) => step.id === id)
  if (from < 0 || index < 0 || index > steps.length || index === from || index === from + 1)
    return steps
  const step = steps[from]!
  return steps.toSpliced(from, 1).toSpliced(index > from ? index - 1 : index, 0, step)
}

/** The same step again. It gets an id of its own. */
export const again = (step: CampaignStep): CampaignStep => ({
  ...structuredClone(step),
  id: newId(),
})

const place = 'vocator-campaign-step'

/** Keeps a step in the browser, so someone can paste it in another campaign or another tab. */
export function keepStep(step: CampaignStep) {
  try {
    localStorage.setItem(place, JSON.stringify(step))
    return true
  } catch {
    return false
  }
}

export function keptStep(): CampaignStep | undefined {
  try {
    return CampaignStepSchema.safeParse(JSON.parse(localStorage.getItem(place) ?? '')).data
  } catch {
    return undefined
  }
}
