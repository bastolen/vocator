import { useLanguage, useWords } from '@vocator/ui-kit';

import {
  inputOf,
  isGroup,
  moment,
  type Rule,
  type RuleGroup,
  type Subject,
} from '../../../server/src/rules.ts';
import { closedWords, segmentWords, unitOf, wordsOfDetail } from './words.ts';

/** Says rules as one sentence, such as "Country is one of Belgium and Age is more than 18". */
export function useSayRules(subjects: Subject[], gone: string) {
  const text = useWords(segmentWords);
  const { locale, number, day } = useSaid();
  const titleOf = (on: string) => subjects.find((subject) => subject.on === on)?.title ?? gone;
  const list = (all: string[]) => new Intl.ListFormat(locale, { type: 'unit' }).format(all);
  const isolate = (part: string) => `\u2068${part}\u2069`;

  /** Such as "Received an email (Autumn newsletter, Open day): at least 2 emails in the last 90 days". */
  function ofEvent({ on, is, value, where = {}, when }: Rule, subject: Subject): string {
    if (subject.closed) {
      return `${isolate(subject.title)} (${closedWords(text, on)})`;
    }
    const which = (subject.details ?? []).flatMap(({ key, title, options, free }) =>
      where[key]?.is === 'contains' || where[key]?.is === 'starts'
        ? `${wordsOfDetail(text, { key, title })?.label ?? title} ${text.operators.usual[where[key].is]} ${isolate(String(where[key].value))}`
        : ((where[key]?.value ?? []) as string[]).map((chosen) => {
            const option = options.find(({ value }) => value === chosen);
            const own = wordsOfDetail(text, { key, title });
            if (free && key !== 'link') {
              return `${own?.label ?? title} ${text.operators.usual.is} ${isolate(chosen)}`;
            }
            return isolate(
              (option && own?.whole[chosen]) ?? option?.label ?? (free ? chosen : text.unknown),
            );
          }),
    );
    const about = which.length ? ` (${list(which)})` : '';
    const times = value as number;
    const count = is === 'never' ? '' : `${number(times)} ${unitOf(text, on, times)}`;
    const period = when && sayPeriod(when);
    const said = [text.operators.usual[is], count, period].filter(Boolean).join(' ');
    return `${isolate(subject.title)}${about}: ${said}`;
  }
  function sayPeriod({ is, value }: NonNullable<Rule['when']>) {
    const input = inputOf(moment.kind, is);
    const said =
      input === 'nothing'
        ? ''
        : input === 'count'
          ? `${number(value as number)} ${is === 'longer-ago' ? text.daysAgo : text.days}`
          : [value]
              .flat()
              .map((one) => day(String(one)))
              .join(` ${text.and} `);
    return `${text.periods[is] ?? text.operators.usual[is]} ${said}`.trim();
  }

  /** Says one rule. What this person may not see, or what is gone, only gets its kind. */
  function ofRule(rule: Rule) {
    const { on, is, value } = rule;
    const subject = subjects.find((subject) => subject.on === on);
    if (!subject) {
      return gone;
    }
    if (subject.kind === 'event') {
      return ofEvent(rule, subject);
    }
    const { kind, title, options } = subject;
    if (subject.closed) {
      return `${isolate(title)} (${closedWords(text, on)})`;
    }
    const operator = text.operators.of[kind]?.[is] ?? text.operators.usual[is];
    const one = (part: unknown): string => {
      if (typeof part === 'boolean') {
        return part ? text.yes : text.no;
      }
      if (typeof part === 'number') {
        return number(part);
      }
      if (kind === 'date') {
        return day(String(part));
      }
      const option = options.find(({ value }) => value === part);
      return `\u2068${option?.label ?? part}\u2069`;
    };
    const input = inputOf(kind, is);
    const said =
      input === 'nothing'
        ? ''
        : input === 'count'
          ? `${number(value as number)} ${is === 'longer-ago' ? text.daysAgo : text.days}`
          : input === 'field'
            ? text.ofContact(`\u2068${titleOf(String(value))}\u2069`)
            : input === 'list'
              ? list((value as string[]).map(one))
              : [value].flat().map(one).join(` ${text.and} `);
    return `\u2068${title}\u2069 ${operator} ${said}`.trim();
  }
  const ofGroup = ({ match, rules }: RuleGroup): string =>
    rules
      .map((item, index) => {
        const said = isGroup(item) ? `(${ofGroup(item)})` : ofRule(item);
        const join = index ? (match === 'all' ? text.and : text.or) : '';
        return [join, item.not && text.not, said].filter(Boolean).join(' ');
      })
      .join(' ');
  return ofGroup;
}

function useSaid() {
  const { locale } = useLanguage();
  return {
    locale,
    number: (value: number) => value.toLocaleString(locale),
    day: (value: string) =>
      new Date(`${value}T00:00:00Z`).toLocaleDateString(locale, {
        ...{ dateStyle: 'medium', timeZone: 'UTC' },
      }),
  };
}
