import { PlusIcon, UsersThreeIcon, XIcon } from '@phosphor-icons/react';
import { useMemo, useState, type ReactNode } from 'react';

import { Button, Field, IconButton, NumberField, useLanguage, useWords } from '@vocator/ui-kit';

import {
  campaignLimits,
  type RandomSettings,
  type SplitSettings,
} from '../../../server/src/campaign-content.ts';
import type { EntrySubject } from '../../../server/src/form-conditions.ts';
import type { Subject } from '../../../server/src/rules.ts';
import { newId } from '../emails/draft.ts';
import { useCountryName } from '../forms/use-country-name.ts';
import { noRules } from '../segments/rule-editor.tsx';
import { useTitleOf } from '../segments/rule-titles.ts';
import { RulesDialog } from '../segments/rules-dialog.tsx';
import { useSayRules } from '../segments/say-rules.ts';
import { useAboutRules, type AboutRules } from '../segments/use-segments.ts';
import { sure } from '../sure.ts';
import { useCampaign } from './context.ts';
import { randomNames, splitNames } from './path-names.ts';
import { campaignWords } from './words.ts';

/** One path in the settings of a split. */
export function PathCard({
  title,
  name,
  onName,
  onRemove,
  children,
}: {
  title: string;
  name?: string;
  onName: (name?: string) => void;
  onRemove?: () => void;
  children: ReactNode;
}) {
  const text = useWords(campaignWords);
  const label = `\u2068${title}\u2069`;
  return (
    <li
      aria-label={title}
      className="flex flex-col gap-3 rounded-control bg-surface-tint p-3.5 forced-colors:border"
    >
      <div className="flex items-end gap-1">
        <div className="min-w-0 grow">
          <Field
            label={text.pathName}
            placeholder={title}
            autoComplete="off"
            maxLength={100}
            value={name ?? ''}
            onChange={({ target }) => onName(target.value || undefined)}
          />
        </div>
        {onRemove && (
          <IconButton
            type="button"
            icon={XIcon}
            label={text.removePath(label)}
            onClick={onRemove}
          />
        )}
      </div>
      {children}
    </li>
  );
}

/** What a rule can be about: the answers of the form, and what Vocator knows of the contact. */
function useCampaignRules(answers: EntrySubject[], isSpam?: boolean): AboutRules | undefined {
  const { data } = useAboutRules('/campaigns/about');
  const countryName = useCountryName();
  return useMemo(
    () =>
      data && {
        ...data,
        subjects: [
          ...answers.map(({ countries, ...subject }): Subject => ({
            ...subject,
            options: countries
              ? subject.options
                  .map(({ value }) => ({ value, label: countryName(value) }))
                  .toSorted((one, other) => one.label.localeCompare(other.label))
              : subject.options,
          })),
          ...(isSpam ? [] : data.subjects),
        ],
      },
    [answers, data, isSpam, countryName],
  );
}

/** The same subjects, where tags, owners and segments have their names too. */
const named = (
  { subjects, tags, owners, segments }: AboutRules,
  titleOf: ReturnType<typeof useTitleOf>,
) => {
  const lists: Record<string, { id: string; name: string }[]> = {
    ...{ tags, owner: owners, segment: segments },
  };
  return subjects.map((one) => {
    const subject = { ...one, title: titleOf(one) };
    const list = lists[subject.kind];
    return list
      ? { ...subject, options: list.map(({ id, name }) => ({ value: id, label: name })) }
      : subject;
  });
};

/** Says who takes a path. Nothing while it does not know yet what the rules are about. */
export function useSayWho(answers: EntrySubject[], isSpam?: boolean) {
  const text = useWords(campaignWords);
  const about = useCampaignRules(answers, isSpam);
  const titleOf = useTitleOf();
  const say = useSayRules(
    useMemo(() => (about ? named(about, titleOf) : []), [about, titleOf]),
    text.goneRule,
  );
  return { about, say: about && say };
}

export function SplitFields({
  settings: { paths, elseName },
  onChange,
}: {
  settings: SplitSettings;
  onChange: (change: Partial<SplitSettings>) => void;
}) {
  const text = useWords(campaignWords);
  const { answers, isSpam } = useCampaign();
  const { about, say } = useSayWho(answers, isSpam);
  const { language } = useLanguage();
  const [open, setOpen] = useState<string>();
  const names = splitNames({ paths, elseName }, { language });
  const change = (index: number, part: Partial<SplitSettings['paths'][number]>) =>
    onChange({ paths: paths.with(index, { ...sure(paths[index]), ...part }) });
  const wanted = paths.findIndex(({ id }) => id === open);
  return (
    <section aria-label={text.paths} className="flex flex-col gap-3">
      <p className="text-small text-text-muted">{isSpam ? text.splitSpamText : text.splitText}</p>
      <ol className="flex flex-col gap-3">
        {paths.map(({ id, name, rules }, index) => (
          <PathCard
            key={id}
            title={sure(names[index])}
            name={name}
            onName={(name) => change(index, { name })}
            onRemove={
              paths.length > 1 ? () => onChange({ paths: paths.toSpliced(index, 1) }) : undefined
            }
          >
            <div role="group" aria-label={text.who} className="flex flex-col items-start gap-2">
              <p className="text-small wrap-anywhere text-text-muted">
                {!rules.rules.length ? text.noWho : (say?.(rules) ?? ' ')}
              </p>
              <Button
                type="button"
                kind="second"
                size="small"
                icon={UsersThreeIcon}
                className="max-sm:h-11"
                disabled={!about}
                onClick={() => setOpen(id)}
              >
                {rules.rules.length ? text.changeWho : text.chooseWho}
              </Button>
            </div>
          </PathCard>
        ))}
        <PathCard
          title={sure(names.at(-1))}
          name={elseName}
          onName={(elseName) => onChange({ elseName })}
        >
          <p className="text-small text-text-muted">{text.elseText}</p>
        </PathCard>
      </ol>
      {paths.length < campaignLimits.paths - 1 && (
        <Button
          type="button"
          kind="quiet"
          size="small"
          icon={PlusIcon}
          className="self-start"
          onClick={() => onChange({ paths: [...paths, { id: newId(), rules: noRules }] })}
        >
          {text.addPath}
        </Button>
      )}
      {wanted >= 0 && about && (
        <RulesDialog
          title={text.whoOf(`\u2068${names[wanted]}\u2069`)}
          intro={text.whoText}
          value={sure(paths[wanted]).rules}
          about={about}
          goneText={text.goneRuleText}
          onClose={() => setOpen(undefined)}
          onSave={(rules) => {
            setOpen(undefined);
            change(wanted, { rules });
          }}
        />
      )}
    </section>
  );
}

/** As even as whole percentages can be. */
const evenly = (paths: RandomSettings['paths']) =>
  paths.map((path, index) => ({
    ...path,
    percent: Math.floor(100 / paths.length) + (index < 100 % paths.length ? 1 : 0),
  }));
const totalOf = (paths: RandomSettings['paths']) =>
  paths.reduce((sum, { percent }) => sum + percent, 0);
const isEven = (paths: RandomSettings['paths']) =>
  JSON.stringify(paths) === JSON.stringify(evenly(paths));

export function RandomFields({
  settings: { paths },
  onChange,
}: {
  settings: RandomSettings;
  onChange: (change: Partial<RandomSettings>) => void;
}) {
  const text = useWords(campaignWords);
  const { language, number } = useLanguage();
  const names = randomNames({ paths }, { language });
  const change = (index: number, part: Partial<RandomSettings['paths'][number]>) =>
    onChange({ paths: paths.with(index, { ...sure(paths[index]), ...part }) });
  /** They stay even when they were. */
  const put = (next: RandomSettings['paths']) =>
    onChange({ paths: isEven(paths) ? evenly(next) : next });
  const total = totalOf(paths);
  return (
    <section aria-label={text.paths} className="flex flex-col gap-3">
      <p className="text-small text-text-muted">{text.randomText}</p>
      <ol className="flex flex-col gap-3">
        {paths.map(({ id, name, percent }, index) => (
          <PathCard
            key={id}
            title={sure(names[index])}
            name={name}
            onName={(name) => change(index, { name })}
            onRemove={paths.length > 2 ? () => put(paths.toSpliced(index, 1)) : undefined}
          >
            <NumberField
              label={text.percent}
              unit="%"
              min={1}
              max={99}
              value={percent || ''}
              onChange={({ target }) => {
                const typed = Math.trunc(Number(target.value)) || 0;
                change(index, { percent: Math.min(100, Math.max(0, typed)) });
              }}
            />
          </PathCard>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p role="status" className={total === 100 ? 'text-small text-text-muted' : 'text-danger'}>
          {text.total(`${number(total)}%`)}
        </p>
        {!isEven(paths) && (
          <Button
            type="button"
            kind="quiet"
            size="small"
            onClick={() => onChange({ paths: evenly(paths) })}
          >
            {text.divide}
          </Button>
        )}
      </div>
      {paths.length < campaignLimits.paths && (
        <Button
          type="button"
          kind="quiet"
          size="small"
          icon={PlusIcon}
          className="self-start"
          onClick={() => put([...paths, { id: newId(), percent: Math.max(0, 100 - total) }])}
        >
          {text.addPath}
        </Button>
      )}
    </section>
  );
}
