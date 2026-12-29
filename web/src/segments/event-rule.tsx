import { Fragment, type ReactNode } from 'react';

import {
  ChoicesField,
  Rule as RuleLine,
  SelectField,
  TextLink,
  useLanguage,
  useWords,
  type Icon,
} from '@vocator/ui-kit';

import {
  inputOf,
  moment,
  operatorsOf,
  type Detail,
  type Operator,
  type Rule,
  type Subject,
} from '../../../server/src/rules.ts';
import { useTitleOf } from './rule-titles.ts';
import { NumberInput, Value } from './rule-value.tsx';
import type { AboutRules } from './use-segments.ts';
import { segmentWords, wordsOfDetail } from './words.ts';

/** Stands for everything, and for a list that someone chooses from, in the field for a detail. */
const [everything, some] = ['', 'some'];
const always = '';

/** A rule about something that people did: which ones, how many and when. */
export function EventRule({
  rule,
  subject,
  about,
  isWrong,
  icon,
  onChange,
  onRemove,
  children,
}: {
  rule: Rule;
  subject: Subject;
  about: AboutRules;
  isWrong: boolean;
  icon: Icon;
  onChange: (rule: Rule) => void;
  onRemove: () => void;
  /** The field for what the rule is about. */
  children: ReactNode;
}) {
  const text = useWords(segmentWords);
  const title = useTitleOf()(subject);
  const { is, value, when, where = {} } = rule;
  const { details = [] } = subject;
  const label = text.ruleAbout(title);
  if (subject.closed) {
    return (
      <RuleLine icon={icon} label={label} onRemove={onRemove}>
        <span>
          <span className="font-semibold">{title}</span>
          <span className="block text-small text-text-muted">{text.closedRule}</span>
        </span>
      </RuleLine>
    );
  }

  /** Leaves out what is empty, so a rule about everything is always the same. */
  function change(part: Partial<Pick<Rule, 'where' | 'when'>>) {
    const next = { where, when, ...part };
    const { where: _, when: __, ...rest } = rule;
    onChange({
      ...rest,
      ...(Object.keys(next.where).length && { where: next.where }),
      ...(next.when && { when: next.when }),
    });
  }
  function choose(key: string, values: string[] | undefined) {
    const { [key]: _, ...others } = where;
    change({ where: values ? { ...others, [key]: { is: 'any', value: values } } : others });
  }
  function say(next: Operator) {
    const { value: _, ...rest } = rule;
    onChange({ ...rest, is: next, ...(next !== 'never' && { value: value ?? 1 }) });
  }
  function during(next: string) {
    const input = (operator: Operator) => inputOf(moment.kind, operator);
    const operator = next as Operator;
    const stays = when && input(when.is) === input(operator);
    change({
      when: next === always ? undefined : { is: operator, ...(stays && { value: when.value }) },
    });
  }

  const count = typeof value === 'number' ? value : 0;
  return (
    <RuleLine
      icon={icon}
      label={label}
      onRemove={onRemove}
      more={
        <>
          <SelectField
            hideLabel
            label={text.howMany}
            value={is}
            options={operatorsOf(subject).map((operator) => ({
              ...{ value: operator, label: text.operators.usual[operator] },
            }))}
            onChange={(next) => say(next as Operator)}
          />
          {is !== 'never' && (
            <NumberInput
              hideLabel
              label={text.howManyNumber}
              min={1}
              unit={subject.on.startsWith('email:') ? text.emails.unit(count) : text.times(count)}
              error={
                isWrong && !(Number.isInteger(value) && count > 0)
                  ? value === undefined
                    ? text.notFinished
                    : text.notRight
                  : undefined
              }
              value={value}
              onChange={(next) => onChange({ ...rule, value: next })}
            />
          )}
          <SelectField
            hideLabel
            label={text.when}
            value={when?.is ?? always}
            options={[
              { value: always, label: text.whenever },
              ...operatorsOf(moment).map((operator) => ({
                value: operator,
                label: text.periods[operator] ?? text.operators.usual[operator],
              })),
            ]}
            onChange={during}
          />
          {when && (
            <Value
              subject={{ ...subject, ...moment }}
              rule={{ on: rule.on, ...when }}
              about={about}
              isWrong={isWrong}
              onChange={(next) => change({ when: { is: when.is, value: next } })}
            />
          )}
          <EmailNotes {...{ rule, subject }} />
        </>
      }
    >
      {children}
      {details.map((detail) => (
        <DetailFields
          key={detail.key}
          detail={detail}
          chosen={where[detail.key]?.value as string[] | undefined}
          isWrong={isWrong}
          onChange={(values) => choose(detail.key, values)}
        />
      ))}
    </RuleLine>
  );
}

/** What Vocator does not find out about opens and clicks, and whom that leaves out. */
function EmailNotes({ rule, subject }: { rule: Rule; subject: Subject }) {
  const { emails: text } = useWords(segmentWords);
  const isOpened = rule.on === 'email:opened';
  if (!isOpened && rule.on !== 'email:clicked') {
    return null;
  }
  const options = subject.details?.find(({ key }) => key === 'email')?.options ?? [];
  const chosen = rule.where?.email?.value as string[] | undefined;
  const isMany = !chosen || options.some(({ value, whole }) => whole && chosen.includes(value));
  const unknown = options.filter(({ value, unknown }) => unknown && chosen?.includes(value));
  // "At most" also fits someone who never did it.
  const hasOthers = rule.is === 'never' || rule.is === 'at-most';
  const general = isOpened
    ? text.anyOpened
    : options.some(({ unknown }) => unknown)
      ? text.anyClicked
      : undefined;
  const lines = [isMany && general, hasOthers && text.neverOpened].filter(Boolean);
  return (
    <div role="status" className="w-full text-small text-text-muted empty:hidden">
      {unknown.length > 0 && (
        <p>
          {isOpened ? text.unknownOpens : text.unknownClicks}{' '}
          {unknown.map(({ value, label }, index) => (
            <Fragment key={value}>
              {index > 0 && ', '}
              <TextLink to={`/emails/${value}`}>
                <bdi>{label}</bdi>
              </TextLink>
            </Fragment>
          ))}
          . {text.changeIt}
        </p>
      )}
      {lines.map((line) => (
        <p key={String(line)}>{line}</p>
      ))}
    </div>
  );
}

/** Which ones count: all of them, a whole kind, or a list that someone chooses. */
function DetailFields({
  detail,
  chosen,
  isWrong,
  onChange,
}: {
  detail: Detail;
  /** Nothing is everything. */
  chosen?: string[];
  isWrong: boolean;
  onChange: (values?: string[]) => void;
}) {
  const text = useWords(segmentWords);
  const { language } = useLanguage();
  const own = wordsOfDetail(text, detail.key);
  const label = own?.label ?? detail.titles[language] ?? detail.title;
  const whole = detail.options.filter((option) => option.whole);
  const single = detail.options.filter((option) => !option.whole);
  const kind =
    chosen?.length === 1 ? whole.find(({ value }) => value === chosen[0])?.value : undefined;
  const gone = (chosen ?? []).filter((id) => !detail.options.some(({ value }) => value === id));
  // An app can also choose a whole kind next to others.
  const mixed = kind ? [] : whole.filter(({ value }) => chosen?.includes(value));
  const labelOf = (value: string, usual: string) => own?.whole[value] ?? usual;
  return (
    <>
      <SelectField
        hideLabel
        label={text.which(label)}
        value={chosen ? (kind ?? some) : everything}
        options={[
          { value: everything, label: own?.any ?? text.any },
          ...whole.map(({ value, label }) => ({ value, label: labelOf(value, label) })),
          { value: some, label: text.oneOf },
        ]}
        onChange={(next) => {
          onChange(next === everything ? undefined : next === some ? [] : [next]);
        }}
      />
      {chosen && !kind && (
        <span className="w-72 max-sm:w-full">
          <ChoicesField
            hideLabel
            label={label}
            error={isWrong && !chosen.length ? text.notFinished : undefined}
            values={chosen}
            options={[
              ...mixed.map(({ value, label }) => ({ value, label: labelOf(value, label) })),
              ...single,
              ...gone.map((value) => ({ value, label: text.unknown })),
            ]}
            onChange={onChange}
          />
        </span>
      )}
    </>
  );
}
