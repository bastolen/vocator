import { useMemo } from 'react';

import { useApi } from '@vocator/plugin-kit/screen';

import type { CampaignChoices } from '../../../server/src/campaigns.ts';
import { useTranslated } from '../fields/use-fields.ts';
import { sure } from '../sure.ts';

/** The emails, the forms and the fields to choose from. */
export function useChoices() {
  const answer = useApi<CampaignChoices>('/campaigns/choices');
  const { data } = answer;
  const named = useMemo(
    () => data?.contact.map((field) => ({ ...field, name: field.id.slice('contact:'.length) })),
    [data],
  );
  // The fields that Vocator starts with have a name in every language.
  const contact = useTranslated(named);
  const translated = useMemo(() => data && { ...data, contact: sure(contact) }, [data, contact]);
  return { ...answer, data: translated };
}
