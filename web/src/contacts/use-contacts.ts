import { useCallback, useEffect, useState } from 'react';

import { api, ApiError, useApi, type Contact, isOffline } from '@vocator/plugin-kit/screen';
import type { BounceReason } from '@vocator/plugin-kit/server';
import { useWords } from '@vocator/ui-kit';

import type { FieldGroup } from '../../../server/src/contact-field-groups.ts';
import type { RuleGroup } from '../../../server/src/rules.ts';
import { useTranslated, type ContactField } from '../fields/use-fields.ts';
import type { Score } from '../scores/use-scores.ts';
import { sure } from '../sure.ts';
import { contactWords } from './words.ts';

/** What the page of one contact gets. */
export interface OneContact extends Contact {
  createdBy: string | null;
  changedAt: string;
  /** Since when they get no marketing, why, and with which email they said so. */
  unsubscribedAt: string | null;
  unsubscribedReason: string | null;
  unsubscribedWith: string | null;
  unsubscribedCause: 'bounce' | 'spam' | null;
  /** Since when nothing arrives at their address, and why. */
  bouncedAt: string | null;
  bouncedReason: BounceReason | null;
  /** Since when they get no email at all. */
  blockedAt: string | null;
  blockedReason: string | null;
  /** Since when they have no scores. Only for who may see scores. */
  leftOutOfScoresAt?: string | null;
  mayEdit: boolean;
  mayDelete: boolean;
}

/** A contact in the list. */
export interface ListedContact extends Contact {
  /**
   * The points by the API name of the score. One that is missing is zero. It is empty for someone
   * without scores, and not there for who may not see them.
   */
  scores?: Record<string, number> | null;
}

export interface AboutContacts {
  owners: { id: string; name: string }[];
  /** Every tag that a contact has. */
  tags: string[];
  /** The ones that this person chose. */
  columns: string[] | null;
  hasAnonymous: boolean;
  /** The fields that people added themselves. */
  fields: ContactField[];
  /** The tabs with fields on the contact page. */
  groups: FieldGroup[];
  maySeeSensitive: boolean;
  /** Only for who may see scores. */
  scores?: Score[];
}

export function useAboutContacts() {
  const { data, ...answer } = useApi<AboutContacts>('/contacts/about');
  const fields = useTranslated(data?.fields);
  return { ...answer, data: data && { ...data, fields: sure(fields) } };
}

export interface Search {
  query: string;
  /** With `score:` and its API name, by the points of a score. */
  sort: 'activity' | 'added' | 'name' | `score:${string}`;
  down: boolean;
  page: number;
  anonymous: boolean;
  /** The same rules as those of a segment. */
  rules?: RuleGroup;
  /** Only the contacts of one import. */
  import?: { id: string; only?: 'added' | 'changed' };
}

interface Found {
  contacts: ListedContact[];
  total: number;
  pageSize: number;
  /** The name of the import that it was about. */
  import?: string | null;
}

/**
 * Searches with a POST, because the server should not get names and email addresses in an address. What
 * was found before stays until there is something new, so the list does not flash while someone types.
 */
export function useSearch(search: Search, isReady = true) {
  const wanted = JSON.stringify(search);
  const [answer, setAnswer] = useState<{ data?: Found; failed?: unknown; of?: string }>({});
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!isReady) {
      return;
    }
    const stop = new AbortController();
    api<Found>('/contacts/search', { json: JSON.parse(wanted), signal: stop.signal }).then(
      (data) => !stop.signal.aborted && setAnswer({ data, of: wanted }),
      (failed) => !stop.signal.aborted && setAnswer({ failed }),
    );
    return () => stop.abort();
  }, [wanted, round, isReady]);

  const onRetry = useCallback(() => {
    setAnswer({});
    setRound((round) => round + 1);
  }, []);
  const { data, failed, of } = answer;
  return {
    data,
    onRetry,
    /** Gets the list again, and what is there stays until then. */
    reload: () => setRound((round) => round + 1),
    /** The filter has a rule that is not possible, such as one about a field that is gone. */
    refused:
      search.rules !== undefined &&
      failed instanceof ApiError &&
      [400, 403, 404].includes(failed.status),
    /** Whether the list is what someone asked for last. */
    current: of === wanted,
    offline: isOffline(failed),
    state: failed ? ('failed' as const) : data ? ('ready' as const) : ('loading' as const),
  };
}

/**
 * What a plugin gets. Sensitive fields are not for plugins, also when this person may see them. They ask
 * for scores on the server.
 */
export const forPlugins = <One extends ListedContact>(
  contact: One,
  fields: ContactField[] = [],
): One => ({
  ...contact,
  scores: undefined,
  fields: Object.fromEntries(
    Object.entries(contact.fields).filter(([name]) =>
      fields.some((field) => field.name === name && !field.sensitive),
    ),
  ),
});

/** The name of a contact, or what else is known. */
export function useNameOf() {
  const { anonymous } = useWords(contactWords);
  return ({
    firstName,
    lastName,
    email,
    externalId,
  }: Pick<Contact, 'firstName' | 'lastName' | 'email' | 'externalId'>) =>
    [firstName, lastName].filter(Boolean).join(' ') || email || externalId || anonymous;
}

export const hasName = ({ firstName, lastName }: Contact) => Boolean(firstName || lastName);
