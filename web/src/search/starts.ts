import {
  BrowserIcon,
  EnvelopeSimpleIcon,
  FlowArrowIcon,
  FunnelSimpleIcon,
  ListChecksIcon,
  PuzzlePieceIcon,
  UserPlusIcon,
} from '@phosphor-icons/react';

import { useUser } from '@vocator/plugin-kit/screen';
import { useLanguage, useWords, type Icon } from '@vocator/ui-kit';

import { hasWords, isEnough, plainText, searchWords } from '../../../server/src/search-text.ts';
import type { Plugin } from '../app.tsx';
import { campaignWords } from '../campaigns/words.ts';
import { contactWords } from '../contacts/words.ts';
import { emailWords } from '../emails/words.ts';
import { formWords } from '../forms/words.ts';
import { pageWords } from '../pages/words.ts';
import { segmentWords } from '../segments/words.ts';

export interface Start {
  to: string;
  title: string;
  icon: Icon;
  /** Opens as a dialog over the page, and can start with a name. */
  isForm?: boolean;
}

/** What this person can make. */
export function useStarts(plugins: Plugin[]): Start[] {
  const { may } = useUser();
  const { language } = useLanguage();
  const contacts = useWords(contactWords);
  const segments = useWords(segmentWords);
  const campaigns = useWords(campaignWords);
  const emails = useWords(emailWords);
  const forms = useWords(formWords);
  const pages = useWords(pageWords);
  const own = [
    { part: 'contacts', title: contacts.newContact, icon: UserPlusIcon },
    { part: 'segments', title: segments.newSegment, icon: FunnelSimpleIcon },
    { part: 'campaigns', title: campaigns.newCampaign, icon: FlowArrowIcon },
    { part: 'emails', title: emails.newEmail, icon: EnvelopeSimpleIcon },
    { part: 'forms', title: forms.newForm, icon: ListChecksIcon },
    { part: 'pages', title: pages.newPage, icon: BrowserIcon },
  ];
  return [
    ...own
      .filter(({ part }) => may(`${part}.view`) && may(`${part}.edit`))
      .map(({ part, title, icon }) => ({ to: `/${part}/new`, title, icon, isForm: true })),
    ...plugins.flatMap(({ id, quickActions }) =>
      quickActions
        .filter(({ permission }) => !permission || may(permission))
        .map(({ path, title, titles }) => ({
          ...{ to: `/plugins/${id}${path && `/${path}`}`, title: titles[language] ?? title },
          icon: PuzzlePieceIcon,
        })),
    ),
  ];
}

export interface FoundStart extends Start {
  /** What the form starts with. */
  name?: string;
  /** Someone typed what this line says, so it is a result. */
  isResult?: boolean;
}

/**
 * What someone can start with these words: the lines that have them, or a line with the name behind it,
 * as in "new campaign open day". Anything else can be the name of what the page they are on is about, or
 * of everything when nothing was found.
 */
export function findStarts(
  starts: Start[],
  typed: string,
  { here, isNothing }: { here: string; isNothing: boolean },
): FoundStart[] {
  if (!isEnough(typed)) {
    return starts;
  }
  const wanted = searchWords(typed);
  const matching = starts.filter(({ title }) => hasWords(wanted, title));
  if (matching.length) {
    return matching.map((start) => ({ ...start, isResult: true }));
  }
  const words = typed.trim().split(/\s+/);
  const before = (title: string) => {
    const own = title.split(/\s+/);
    const isStart = own.every((word, index) => plainText(word) === plainText(words[index] ?? ''));
    return isStart && words.length > own.length ? words.slice(own.length).join(' ') : undefined;
  };
  const named = starts.flatMap((start) => {
    const name = start.isForm && before(start.title);
    return name ? [{ ...start, name, isResult: true }] : [];
  });
  if (named.length) {
    return named;
  }
  const forms = starts.filter(({ isForm }) => isForm);
  const ofPage = forms.filter(({ to }) => `${here}/`.startsWith(to.replace(/new$/, '')));
  return (ofPage.length || !isNothing ? ofPage : forms).map((start) => ({
    ...start,
    name: words.join(' '),
  }));
}
