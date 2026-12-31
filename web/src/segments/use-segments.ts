import { useMemo } from 'react';

import { useApi } from '@vocator/plugin-kit/screen';
import { useLanguage } from '@vocator/ui-kit';

import type { RuleGroup, Subject } from '../../../server/src/rules.ts';
import { useTranslated } from '../fields/use-fields.ts';
import { useShownTitle } from '../scores/use-scores.ts';
import { sure } from '../sure.ts';

/** A segment in the list. */
export interface SegmentRow {
  id: string;
  name: string;
  description: string;
  /** Counted in the last update. */
  people: number;
  withEmail: number;
  withPhone: number;
  hasRules: boolean;
  /** A rule is about a sensitive field that this person may not see. */
  closed: boolean;
  /** A rule is about something that is gone. */
  broken: boolean;
  rulesChangedAt: string;
  /** Empty until the command ran for the first time. */
  updatedAt: string | null;
}

/** What the page of one segment gets. */
export interface Segment extends Omit<SegmentRow, 'hasRules' | 'broken'> {
  /** Nothing when it is closed. */
  rules: RuleGroup | null;
  /** How many contacts there are, in the segment or not. */
  all: number;
  /** With the last update. */
  joined: number;
  left: number;
}

/** Someone in a list of a segment, with the least that shows who it is. */
export interface Someone {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  externalId: string | null;
}

export type Choice = 'in' | 'out' | null;

interface Named {
  id: string;
  name: string;
}

export interface AboutRules {
  subjects: Subject[];
  tags: Named[];
  owners: Named[];
  segments: Named[];
}

const start = 'contact:';

/** What rules can be about, in the language of whoever looks. */
export function useAboutRules(path = '/segments/about') {
  const { data, ...answer } = useApi<AboutRules>(path);
  const { language } = useLanguage();
  const shown = useShownTitle();
  const named = useMemo(
    () =>
      data?.subjects.map((subject) => ({
        ...subject,
        title: subject.score ? shown(subject.title) : (subject.titles[language] ?? subject.title),
        options: subject.score
          ? subject.options.map(({ value, label }) => ({ value, label: shown(label) }))
          : subject.options,
        name: subject.on.startsWith(start) ? subject.on.slice(start.length) : '',
      })),
    [data, language, shown],
  );
  const subjects = useTranslated(named);
  return { ...answer, data: data && { ...data, subjects: sure(subjects) } };
}
