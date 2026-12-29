import { useLanguage, useWords } from '@vocator/ui-kit';

import {
  inputOf,
  isGroup,
  type Rule,
  type RuleGroup,
  type Subject,
} from '../../../server/src/rules.ts';
import { segmentWords } from './words.ts';

/** Says rules as one sentence, such as "Country is one of Belgium and Age is more than 18". */
export function useSayRules(subjects: Subject[], gone: string) {
  const text = useWords(segmentWords);
  const { locale, number, day } = useSaid();
  const titleOf = (on: string) => subjects.find((subject) => subject.on === on)?.title ?? gone;
  function ofRule({ on, is, value }: Rule) {
    const subject = subjects.find((subject) => subject.on === on);
    if (!subject) {
      return gone;
    }
    const { kind, title, options } = subject;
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
              ? new Intl.ListFormat(locale, { type: 'unit' }).format((value as string[]).map(one))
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
