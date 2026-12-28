import type { CampaignStepScreenTools } from '@vocator/plugin-kit/screen'
import { createContext, useContext } from 'react'
import type { EntrySubject } from '../../../server/src/form-conditions.ts'

/** The campaign that someone has open, for the steps of Vocator. */
interface Open {
  id: string
  tools: CampaignStepScreenTools
  timeZone: string
  /** What a rule about the answers of the form can be about. */
  answers: EntrySubject[]
}
export const CampaignContext = createContext<Open | undefined>(undefined)

export const useCampaign = () => useContext(CampaignContext)!
