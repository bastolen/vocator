import type { CampaignStepScreenTools } from '@vocator/plugin-kit/screen'
import { createContext, useContext } from 'react'
import { dutch } from '../fields/use-fields.ts'
import type { CampaignChoices } from '../../../server/src/campaigns.ts'
import type { EntrySubject } from '../../../server/src/form-conditions.ts'

type Named = { id: string; name: string }[]

/** What the steps of Vocator know next to what those of plugins get. */
export interface OwnTools extends CampaignStepScreenTools {
  segments: Named
  campaigns: Named
  users: Named
  tags: string[]
  /** The titles of the fields of a contact, by name. */
  names: Record<string, string>
}

/** The titles of the fields that a step can change, by name. */
const fieldNames = (contact: { id: string; title: string }[], language: string) => ({
  ...(language === 'nl'
    ? { first_name: 'Voornaam', last_name: 'Achternaam', phone: 'Telefoon' }
    : { first_name: 'First name', last_name: 'Last name', phone: 'Phone' }),
  ...(language === 'nl' ? dutch : {}),
  ...Object.fromEntries(contact.map(({ id, title }) => [id.slice('contact:'.length), title])),
})

export const ownTools = (choices: CampaignChoices, language: string) => ({
  ...{ segments: choices.segments, campaigns: choices.campaigns, users: choices.users },
  ...{ emails: choices.emails, tags: choices.tags, names: fieldNames(choices.contact, language) },
})

/** The campaign that someone has open, for the steps of Vocator. */
interface Open {
  id: string
  tools: OwnTools
  timeZone: string
  /** What a rule about the answers of the form can be about. */
  answers: EntrySubject[]
  /** On the route of suspected spam, which has no contact. */
  isSpam?: boolean
}
export const CampaignContext = createContext<Open | undefined>(undefined)

export const useCampaign = () => useContext(CampaignContext)!
