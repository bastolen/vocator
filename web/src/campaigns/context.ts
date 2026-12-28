import type { CampaignStepScreenTools } from '@vocator/plugin-kit/screen'
import { createContext, useContext } from 'react'

/** The campaign that someone has open, for the steps of Vocator. */
interface Open {
  id: string
  tools: CampaignStepScreenTools
  timeZone: string
}
export const CampaignContext = createContext<Open | undefined>(undefined)

export const useCampaign = () => useContext(CampaignContext)!
