import { useCallback, useEffect, useMemo, useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';

import type { CampaignStart } from '../../../server/src/campaign-content.ts';
import type { CampaignChoices, CampaignEvent } from '../../../server/src/campaigns.ts';

/** The choices, with what other systems sent when one starts this campaign. */
export function useEventChoices(id: string, { type }: CampaignStart, choices: CampaignChoices) {
  const isEvent = type === 'event';
  const [event, setEvent] = useState<CampaignEvent>();
  const refresh = useCallback(async () => {
    if (isEvent) {
      setEvent(await api<CampaignEvent>(`/campaigns/${id}/event`));
    }
  }, [id, isEvent]);
  useEffect(() => {
    // Without an answer there are no names yet, and the button to refresh says why.
    const look = () => void refresh().catch(() => {});
    look();
    // Someone sends a first request from another window.
    window.addEventListener('focus', look);
    return () => window.removeEventListener('focus', look);
  }, [refresh]);
  return {
    refresh,
    choices: useMemo(() => (event ? { ...choices, event } : choices), [choices, event]),
  };
}
