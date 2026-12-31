import { Fragment, useRef, type ReactNode } from 'react';

import { useApi } from '@vocator/plugin-kit/screen';
import {
  ChoicesField,
  Field,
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
  type Part,
  type Rule,
  type Subject,
} from '../../../server/src/rules.ts';
import { useTitleOf } from './rule-titles.ts';
import { NumberInput, Value } from './rule-value.tsx';
import type { AboutRules } from './use-segments.ts';
import { closedWords, segmentWords, unitOf, wordsOfDetail } from './words.ts';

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
          <span className="block text-small text-text-muted">{closedWords(text, rule.on)}</span>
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
  function choose(key: string, part: Part | undefined) {
    const { [key]: _, ...others } = where;
    change({ where: part ? { ...others, [key]: part } : others });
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
              unit={unitOf(text, rule.on, count)}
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
          <VisitNotes rule={rule} />
        </>
      }
    >
      {children}
      <EventDetails {...{ on: rule.on, details, where, isWrong }} onChoose={choose} />
    </RuleLine>
  );
}

/** The fields for which ones count, such as which emails or which page. Rules of scores have them too. */
export function EventDetails({
  on,
  details,
  where,
  isWrong,
  onChoose,
}: {
  on: string;
  details: Detail[];
  where: NonNullable<Rule['where']>;
  isWrong: boolean;
  /** Without a part, every one counts. */
  onChoose: (key: string, part?: Part) => void;
}) {
  /** Only the links of emails that someone chose fit in a list. */
  const emails = ((where.email?.value ?? []) as string[]).filter((id) =>
    details.some(({ options }) => options.some(({ value, whole }) => value === id && !whole)),
  );
  if (on === 'visit:utm') {
    return <UtmFields {...{ details, where, isWrong }} onChange={onChoose} />;
  }
  return details.map((detail) =>
    detail.key === 'link' && detail.free ? (
      <LinkFields
        key={detail.key}
        emails={emails}
        chosen={where[detail.key]}
        isWrong={isWrong}
        onChange={(part) => onChoose(detail.key, part)}
      />
    ) : detail.free ? (
      <TextFields
        key={detail.key}
        detail={detail}
        chosen={where[detail.key]}
        isWrong={isWrong}
        onChange={(part) => onChoose(detail.key, part)}
      />
    ) : (
      <DetailFields
        key={detail.key}
        detail={detail}
        chosen={where[detail.key]?.value as string[] | undefined}
        isWrong={isWrong}
        onChange={(value) => onChoose(detail.key, value && { is: 'any', value })}
      />
    ),
  );
}

/** What Vocator does not find out about opens and clicks, and whom that leaves out. */
function EmailNotes({ rule, subject }: { rule: Rule; subject: Subject }) {
  const { emails: text } = useWords(segmentWords);
  const notes = {
    'email:opened': {
      ...{ unknown: text.unknownOpens, any: text.anyOpened, never: text.neverOpened },
    },
    'email:clicked': {
      ...{ unknown: text.unknownClicks, any: text.anyClicked },
      never: rule.where?.link ? text.neverLink : text.neverClicked,
    },
    'email:not-opened': {
      ...{ unknown: text.unknownNotOpened, any: text.anyNotOpened, never: undefined },
    },
    'email:not-clicked': {
      ...{ unknown: text.unknownClicks, any: text.anyClicked, never: undefined },
    },
  }[rule.on];
  if (!notes) {
    return null;
  }
  const options = subject.details?.find(({ key }) => key === 'email')?.options ?? [];
  const chosen = rule.where?.email?.value as string[] | undefined;
  const isMany = !chosen || options.some(({ value, whole }) => whole && chosen.includes(value));
  const unknown = options.filter(({ value, unknown }) => unknown && chosen?.includes(value));
  // "At most" also fits someone who never did it.
  const hasOthers = rule.is === 'never' || rule.is === 'at-most';
  const lines = [
    isMany && options.some(({ unknown }) => unknown) && notes.any,
    hasOthers && notes.never,
  ].filter(Boolean);
  return (
    <div role="status" className="w-full text-small text-text-muted empty:hidden">
      {unknown.length > 0 && (
        <p>
          {notes.unknown}{' '}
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

function VisitNotes({ rule: { on, is, where } }: { rule: Rule }) {
  const { visits: text } = useWords(segmentWords);
  if (!on.startsWith('visit:')) {
    return null;
  }
  // "At most" also fits someone who never did it.
  const hasOthers = is === 'never' || is === 'at-most';
  return (
    <div role="status" className="w-full text-small text-text-muted empty:hidden">
      {where?.page && <p>{text.pageHint}</p>}
      {hasOthers && <p>{text.never}</p>}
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
  const own = wordsOfDetail(text, detail);
  const label = own?.label ?? detail.titles[language] ?? detail.title;
  const whole = detail.options.filter((option) => option.whole);
  const single = detail.options.filter((option) => !option.whole);
  const kind =
    chosen?.length === 1 ? whole.find(({ value }) => value === chosen[0])?.value : undefined;
  const gone = (chosen ?? []).filter((id) => !detail.options.some(({ value }) => value === id));
  // An app can also choose a whole kind next to others.
  const mixed = kind ? [] : whole.filter(({ value }) => chosen?.includes(value));
  /** A title of a plugin does not always fit in a sentence, so it comes before the choice. */
  const say = (word: string) => (own ? word : `${label}: ${word}`);
  const labelOf = (value: string, usual: string) => own?.whole[value] ?? usual;
  return (
    <>
      <SelectField
        hideLabel
        label={text.which(label)}
        value={chosen ? (kind ?? some) : everything}
        options={[
          { value: everything, label: own?.any ?? say(text.any) },
          ...whole.map(({ value, label }) => ({ value, label: labelOf(value, label) })),
          { value: some, label: say(text.oneOf) },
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
              ...single.map(({ value, label }) => ({ value, label: labelOf(value, label) })),
              ...gone.map((value) => ({ value, label: text.unknown })),
            ]}
            onChange={onChange}
          />
        </span>
      )}
    </>
  );
}

/** Only the values that someone chose, and one field to choose another. All of them would be a lot. */
function UtmFields({
  details,
  where,
  isWrong,
  onChange,
}: {
  details: Detail[];
  where: NonNullable<Rule['where']>;
  isWrong: boolean;
  onChange: (key: string, part?: Part) => void;
}) {
  const { visits: text } = useWords(segmentWords);
  const more = useRef<HTMLSpanElement>(null);
  const isChosen = ({ key }: Detail) => Boolean(where[key]);
  const others = details.filter((detail) => !isChosen(detail));
  return (
    <>
      {details.filter(isChosen).map((detail) => (
        <TextFields
          key={detail.key}
          detail={detail}
          chosen={where[detail.key]}
          isWrong={isWrong}
          onChange={(part) => {
            onChange(detail.key, part);
            if (!part) {
              // The field that had the focus is gone.
              requestAnimationFrame(() => more.current?.querySelector('button')?.focus());
            }
          }}
        />
      ))}
      <span ref={more}>
        {others.length > 0 && (
          <SelectField
            hideLabel
            label={text.addUtm}
            value={everything}
            options={[
              {
                value: everything,
                label: others.length < details.length ? text.addUtm : text.anyUtm,
              },
              ...others.map(({ key }) => ({ value: key, label: key })),
            ]}
            onChange={(key) => key !== everything && onChange(key, { is: 'any', value: [] })}
          />
        )}
      </span>
    </>
  );
}

/** A text that someone writes, such as the address of a page: exactly, how it starts, or a part of it. */
function TextFields({
  detail,
  chosen,
  isWrong,
  onChange,
}: {
  detail: Detail;
  chosen?: Part;
  isWrong: boolean;
  onChange: (part?: Part) => void;
}) {
  const text = useWords(segmentWords);
  const { language } = useLanguage();
  const own = wordsOfDetail(text, detail);
  const label = own?.label ?? detail.titles[language] ?? detail.title;
  const isExact = chosen?.is === 'any';
  const values = [chosen?.value ?? []].flat().map(String);
  // Only an app can choose more than one.
  const isMany = isExact && values.length > 1;
  const typed = values[0] ?? '';
  const write = (is: Operator, value: string) =>
    onChange(is === 'any' ? { is, value: value ? [value] : [] } : { is, ...(value && { value }) });
  const say = (word: string) => `${label.startsWith('utm_') ? label : label.toLowerCase()} ${word}`;
  return (
    <>
      <SelectField
        hideLabel
        label={text.which(label)}
        value={chosen?.is ?? everything}
        options={[
          { value: everything, label: own?.any ?? text.any },
          { value: 'any', label: say(isMany ? text.operators.usual.any : text.operators.usual.is) },
          { value: 'starts', label: say(text.operators.usual.starts) },
          { value: 'contains', label: say(text.operators.usual.contains) },
        ]}
        onChange={(next) =>
          next === everything ? onChange() : write(next as Operator, isMany ? '' : typed)
        }
      />
      {chosen && (
        <span className="w-72 max-sm:w-full">
          {isMany ? (
            <ChoicesField
              hideLabel
              label={label}
              values={values}
              options={values.map((value) => ({ value, label: value }))}
              onChange={(value) => onChange({ is: 'any', value })}
            />
          ) : (
            <Field
              hideLabel
              label={label}
              autoComplete="off"
              dir="ltr"
              maxLength={500}
              error={isWrong && !typed.trim() ? text.notFinished : undefined}
              value={typed}
              onChange={({ target }) => write(chosen.is, target.value)}
            />
          )}
        </span>
      )}
    </>
  );
}

/** Which link someone clicked: any of them, one of a list, or one with these words in its address. */
function LinkFields({
  emails,
  chosen,
  isWrong,
  onChange,
}: {
  /** The emails whose links are in the list. */
  emails: string[];
  chosen?: Part;
  isWrong: boolean;
  onChange: (part?: Part) => void;
}) {
  const text = useWords(segmentWords);
  const { label, any, some, part } = text.details.link;
  const isList = chosen?.is === 'any';
  const value = chosen?.value;
  return (
    <>
      <SelectField
        hideLabel
        label={text.which(label)}
        value={chosen?.is ?? everything}
        options={[
          { value: everything, label: any },
          ...(emails.length || isList ? [{ value: 'any', label: some }] : []),
          { value: 'contains', label: part },
        ]}
        onChange={(next) => {
          onChange(
            next === 'any'
              ? { is: 'any', value: [] }
              : next === 'contains'
                ? { is: 'contains' }
                : undefined,
          );
        }}
      />
      {chosen && (
        <span className="w-72 max-sm:w-full">
          {isList ? (
            <LinkList
              key={emails.join()}
              {...{ emails, isWrong }}
              values={value as string[]}
              onChange={(value) => onChange({ is: 'any', value })}
            />
          ) : (
            <Field
              hideLabel
              label={part}
              autoComplete="off"
              dir="ltr"
              maxLength={500}
              placeholder="/courses/ceramics"
              error={isWrong && !String(value ?? '').trim() ? text.notFinished : undefined}
              value={String(value ?? '')}
              onChange={({ target }) =>
                onChange({ is: 'contains', ...(target.value && { value: target.value }) })
              }
            />
          )}
        </span>
      )}
    </>
  );
}

function LinkList({
  emails,
  values,
  isWrong,
  onChange,
}: {
  emails: string[];
  values: string[];
  isWrong: boolean;
  onChange: (values: string[]) => void;
}) {
  const text = useWords(segmentWords);
  const { data = [], error } = useApi<string[]>(`/emails/links?emails=${emails.join()}`);
  // A link that was only in an older version, or in another email, stays until someone unticks it.
  const links = [...new Set([...data, ...values])];
  const problem = error ? text.emails.linksFailed : undefined;
  return (
    <ChoicesField
      hideLabel
      label={text.details.link.label}
      error={problem ?? (isWrong && !values.length ? text.notFinished : undefined)}
      values={values}
      options={links.map((link) => ({ value: link, label: link }))}
      onChange={onChange}
    />
  );
}
