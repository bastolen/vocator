import { useLanguage, useWords } from '@vocator/ui-kit';

import type { Part, Subject } from '../../../server/src/rules.ts';
import { mostAtOnce, type ChangedRules, type Often } from '../../../server/src/score-changes.ts';
import type { AlsoChanged } from '../../../server/src/score-rules.ts';
import { isolate } from './use-scores.ts';
import { scoreWords } from './words.ts';

export type Wheres = Record<string, Part>;

export interface ScoreRule {
  id: string;
  kind: string;
  details: Wheres;
  points: number;
  often: Often;
}

/** What gives points in one score. */
export interface ScoreRules {
  kinds: Subject[];
  rules: ScoreRule[];
  /** The forms and campaigns that change it themselves, as far as this person may see them. */
  others: AlsoChanged[];
  hidden: number;
  /** Whether Vocator finds out who opened an email, unless that email says otherwise. */
  knowsOpens: boolean;
}

/** A rule while someone changes the score, with what they typed as its points. */
export interface RuleRow extends Omit<ScoreRule, 'id' | 'points'> {
  key: string;
  /** Without it, it is a new rule. */
  id?: string;
  points: string;
}

/** Such as "+5", as someone typed it. It gives nothing for what is not a number of points. */
export function readPoints(typed: string) {
  const plain = typed.trim().replace(/^[\u2212\u2013]/, '-');
  const points = /^[+-]?\d{1,7}$/.test(plain) ? Number(plain) : 0;
  return points && Math.abs(points) <= mostAtOnce ? points : undefined;
}
export const showPoints = (points: number) => (points > 0 ? `+${points}` : String(points));

export const toRow = ({ points, ...rule }: ScoreRule): RuleRow => ({
  ...rule,
  ...{ key: rule.id, points: showPoints(points) },
});

/** Only what someone changed, so what a colleague did meanwhile stays. */
export function changedRules(rows: RuleRow[], old: ScoreRule[]): ChangedRules | undefined {
  const saved = rows.flatMap(({ key: _, points, ...rule }) => {
    const next = { ...rule, points: readPoints(points) ?? 0 };
    const before = old.find(({ id }) => id === rule.id);
    const isSame =
      before &&
      before.kind === next.kind &&
      before.points === next.points &&
      before.often === next.often &&
      JSON.stringify(before.details) === JSON.stringify(next.details);
    return isSame ? [] : next;
  });
  const deleted = old.filter(({ id }) => !rows.some((row) => row.id === id)).map(({ id }) => id);
  return saved.length || deleted.length ? { saved, deleted } : undefined;
}

export function useTitleOfKind() {
  const text = useWords(scoreWords);
  const { language } = useLanguage();
  return ({ on, title, titles }: Subject) => text.ruleKinds[on] ?? titles[language] ?? title;
}

/** Says a rule as one sentence, such as "Visits a page that contains /donate". */
export function useSayRule(kinds: Subject[]) {
  const text = useWords(scoreWords);
  const { locale } = useLanguage();
  const titleOf = useTitleOfKind();
  const { says } = text;

  return ({ kind, details }: Pick<ScoreRule, 'kind' | 'details'>) => {
    const subject = kinds.find(({ on }) => on === kind);
    if (!subject) {
      return text.goneRule;
    }
    const or = (all: string[]) =>
      new Intl.ListFormat(locale, { type: 'disjunction' }).format(all.map(isolate));
    /** Such as "a page that contains /donate". */
    const say = (words: Record<'any' | 'starts' | 'contains', string>, part: Part) =>
      `${words[part.is as keyof typeof words]} ${or([part.value ?? []].flat().map(String))}`;
    const { email, link, page, name, value } = details;
    const emails = () => {
      const chosen = (email?.value ?? []) as string[];
      const options = subject.details?.find(({ key }) => key === 'email')?.options ?? [];
      return chosen.length === 1 && says.whole[String(chosen[0])]
        ? String(says.whole[String(chosen[0])])
        : chosen.length
          ? or(
              chosen.map(
                (id) =>
                  says.whole[id] ??
                  options.find((option) => option.value === id)?.label ??
                  says.unknown,
              ),
            )
          : says.anyEmail;
    };
    const said =
      subject.closed || !(kind.startsWith('email:') || kind.startsWith('visit:'))
        ? titleOf(subject)
        : kind === 'email:opened'
          ? says.opens(emails())
          : kind === 'email:clicked'
            ? link
              ? says.clicksLink(emails(), say(says.link, link))
              : says.clicks(emails())
            : kind === 'visit:page'
              ? says.visits(page ? say(says.page, page) : says.anyPage)
              : value
                ? says.doesWith(
                    name ? say(says.event, name) : says.anyEvent,
                    say(says.value, value),
                  )
                : says.does(name ? say(says.event, name) : says.anyEvent);
    return said.charAt(0).toLocaleUpperCase(locale) + said.slice(1);
  };
}
