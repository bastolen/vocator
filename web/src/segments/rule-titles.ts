import { useCallback } from 'react';

import { useWords } from '@vocator/ui-kit';

import type { Subject } from '../../../server/src/rules.ts';
import { stopWords } from '../contacts/contactable-words.ts';
import { contactWords } from '../contacts/words.ts';
import { words } from '../words.ts';
import { isAboutScore, segmentWords } from './words.ts';

/** The words for what a rule is about. Fields and plugins bring their own title. */
export function useTitleOf() {
  const text = useWords(segmentWords);
  const contact = useWords(contactWords);
  const own = useWords(words);
  const stops = useWords(stopWords);
  return useCallback(
    ({ on, title }: Subject) => {
      if (isAboutScore(on)) {
        if (!title) {
          return text.score;
        }
        // Without marks around the name, because people type this to find it.
        return on.startsWith('level:') ? text.scoreLevel(title) : text.scorePoints(title);
      }
      const titles: Record<string, string> = {
        ...{ 'contact:first_name': contact.firstName, 'contact:last_name': contact.lastName },
        ...{ 'contact:email': own.email, 'contact:phone': contact.phone },
        ...{ 'contact:external_id': contact.externalId, tags: text.tags, owner: text.owner },
        ...{ added: text.added, activity: text.activity, segment: text.segment },
        ...{ unsubscribed: stops.unsubscribed, 'unsubscribed-reason': stops.unsubscribedReason },
        'unsubscribed-cause': stops.unsubscribedCause,
        ...{ blocked: stops.blocked, 'blocked-reason': stops.blockedReason },
        ...{ 'email:received': text.emails.received, 'email:opened': text.emails.opened },
        'email:clicked': text.emails.clicked,
        ...{
          'email:not-opened': text.emails.notOpened,
          'email:not-clicked': text.emails.notClicked,
        },
        ...{ 'visit:last': text.visits.last, 'visit:page': text.visits.page },
        ...{ 'visit:utm': text.visits.utm, 'visit:device': text.visits.device },
        ...{ 'visit:bottom': text.visits.bottom, 'visit:link': text.visits.link },
        ...{ 'visit:download': text.visits.download, 'visit:search': text.visits.search },
        'visit:event': text.visits.event,
        ...{ campaign: text.inCampaign, 'campaign-done': text.throughCampaign },
      };
      return title || titles[on] || on;
    },
    [text, contact, own, stops],
  );
}
