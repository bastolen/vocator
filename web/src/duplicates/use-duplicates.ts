import { useCallback, useEffect, useState } from 'react';

import { api, useApi, type Contact, isOffline } from '@vocator/plugin-kit/screen';
import { useLanguage, useWords } from '@vocator/ui-kit';

import type { FieldType } from '../../../server/src/field-types.ts';
import { mainFields, type RuleField } from '../../../server/src/match-kinds.ts';
import { contactWords } from '../contacts/words.ts';
import { useTranslated, type ContactField } from '../fields/use-fields.ts';
import { sure } from '../sure.ts';
import { words } from '../words.ts';
import { duplicateWords } from './words.ts';

export interface DuplicateRule {
  id: string;
  fields: RuleField[];
  action: 'show' | 'update';
  /** Whether all contacts that were there already are compared with it. */
  checked: boolean;
  /** Not when the plugin that compares a field is gone. */
  works: boolean;
}

export function useRules() {
  const { data, ...answer } = useApi<{
    rules: DuplicateRule[];
    fields: ContactField[];
    /** Whether the command that compares the contacts runs now. */
    checking: boolean;
  }>('/duplicates/rules');
  const fields = useTranslated(data?.fields);
  return { ...answer, data: data && { ...data, fields: sure(fields) } };
}

/** A field that a rule can compare. */
export interface Comparable {
  name: string;
  title: string;
  type: FieldType;
  sensitive: boolean;
}

/** The main fields and the custom ones, with their titles. */
export function useComparable(custom: ContactField[] = []): Comparable[] {
  const text = useWords(contactWords);
  const own = useWords(words);
  const titles = {
    ...{ first_name: text.firstName, last_name: text.lastName },
    ...{ email: own.email, phone: text.phone },
  };
  return [
    ...mainFields.map(({ name, type }) => ({ name, type, title: titles[name], sensitive: false })),
    ...custom,
  ];
}

interface Reason {
  kind: 'externalId' | 'email' | 'unique' | 'rule' | 'received';
  fields: { name: string; match: string }[];
}

export interface PossiblePair {
  contacts: [PossibleContact, PossibleContact];
  reasons: Reason[];
}
export type PossibleContact = Contact & { mayEdit: boolean; mayDelete: boolean };

interface Found {
  pairs: PossiblePair[];
  total: number;
  pageSize: number;
}

/** The possible duplicates, of everyone or of one contact. */
export function usePossibleDuplicates(page: number, contactId?: string) {
  const wanted = JSON.stringify({ page, contactId });
  const [answer, setAnswer] = useState<{ data?: Found; failed?: unknown; of?: string }>({});
  const [round, setRound] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    api<Found>('/duplicates/search', { json: JSON.parse(wanted), signal: stop.signal }).then(
      (data) => !stop.signal.aborted && setAnswer({ data, of: wanted }),
      (failed) => !stop.signal.aborted && setAnswer({ failed }),
    );
    return () => stop.abort();
  }, [wanted, round]);
  const { data, failed, of } = answer;
  return {
    ...{ data, current: of === wanted },
    reload: useCallback(() => setRound((round) => round + 1), []),
    offline: isOffline(failed),
    state: failed ? ('failed' as const) : data ? ('ready' as const) : ('loading' as const),
  };
}

/** Says why two contacts are in the list, such as "Same: Phone. Similar: First name and Last name". */
export function useReasons(custom?: ContactField[]) {
  const text = useWords(duplicateWords);
  const { locale } = useLanguage();
  const known = useComparable(custom);
  const list = (names: string[]) =>
    new Intl.ListFormat(locale).format(
      names.map((name) =>
        name === 'external_id'
          ? text.externalId
          : (known.find((field) => field.name === name)?.title ?? name),
      ),
    );
  return (reasons: Reason[]) => {
    const fields = reasons
      .filter(({ kind }) => kind !== 'received')
      .flatMap(({ fields }) => fields);
    // Only a plugin decides itself what looks alike, and its ways have a colon.
    const same = new Set(
      fields.filter(({ match }) => !match.includes(':')).map(({ name }) => name),
    );
    const similar = new Set(fields.map(({ name }) => name).filter((name) => !same.has(name)));
    return [
      same.size && text.same(list([...same])),
      similar.size && text.similar(list([...similar])),
      reasons.some(({ kind }) => kind === 'received') && text.received,
    ].filter((line) => typeof line === 'string');
  };
}
