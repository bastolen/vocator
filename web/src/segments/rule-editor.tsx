import {
  CalendarBlankIcon,
  CheckSquareIcon,
  FunnelSimpleIcon,
  HashIcon,
  ListBulletsIcon,
  PathIcon,
  PlusIcon,
  PuzzlePieceIcon,
  QuestionIcon,
  TagIcon,
  TextTIcon,
  UserIcon,
} from '@phosphor-icons/react';
import { Fragment, useCallback, useRef, useState, type ComponentProps } from 'react';

import {
  Button,
  ChoiceField,
  ChoicesField,
  DateField,
  Field,
  NumberField,
  Row,
  Rule as RuleLine,
  RuleGroup as GroupCard,
  RuleJoin,
  SelectField,
  useLanguage,
  useWords,
  type Icon,
  type Join,
} from '@vocator/ui-kit';

import {
  deepest,
  inputOf,
  isComplete,
  isGroup,
  operatorsOf,
  type Kind,
  type Operator,
  type Rule,
  type RuleGroup,
  type RuleValue,
  type Subject,
} from '../../../server/src/rules.ts';
import { stopWords } from '../contacts/contactable-words.ts';
import { contactWords } from '../contacts/words.ts';
import { sure } from '../sure.ts';
import { words } from '../words.ts';
import type { AboutRules } from './use-segments.ts';
import { segmentWords } from './words.ts';

type Item = Rule | RuleGroup;

/** A rule that someone still has to choose something for. */
const newRule = (): Rule => ({ on: '', is: 'is' });
export const noRules: RuleGroup = { match: 'all', rules: [] };

const icons: Record<Kind, Icon> = {
  ...{ text: TextTIcon, number: HashIcon, date: CalendarBlankIcon, 'date-time': CalendarBlankIcon },
  ...{ 'yes-no': CheckSquareIcon, choice: ListBulletsIcon, choices: ListBulletsIcon },
  ...{ tags: TagIcon, owner: UserIcon, segment: FunnelSimpleIcon, campaign: PathIcon },
};

/** The words for what a rule is about. Fields and plugins bring their own title. */
export function useTitleOf() {
  const text = useWords(segmentWords);
  const contact = useWords(contactWords);
  const own = useWords(words);
  const stops = useWords(stopWords);
  return useCallback(
    ({ on, title }: Subject) => {
      const titles: Record<string, string> = {
        ...{ 'contact:first_name': contact.firstName, 'contact:last_name': contact.lastName },
        ...{ 'contact:email': own.email, 'contact:phone': contact.phone },
        ...{ 'contact:external_id': contact.externalId, tags: text.tags, owner: text.owner },
        ...{ added: text.added, activity: text.activity, segment: text.segment },
        ...{ unsubscribed: stops.unsubscribed, 'unsubscribed-reason': stops.unsubscribedReason },
        'unsubscribed-cause': stops.unsubscribedCause,
        ...{ blocked: stops.blocked, 'blocked-reason': stops.blockedReason },
        ...{ campaign: text.inCampaign, 'campaign-done': text.throughCampaign },
      };
      return title || titles[on] || on;
    },
    [text, contact, own, stops],
  );
}

interface Shared {
  about: AboutRules;
  /** The segment itself, which cannot be in its own rules. */
  segmentId?: string;
  /** Shows what is not finished, once someone tried to save. */
  tried: boolean;
  /** Whether someone can only look. */
  disabled?: boolean;
  /** For rules that are not about contacts: what to do with one about something that is gone. */
  goneText?: string;
  /** Without headings between what a rule can be about. */
  flat?: boolean;
}

/** Every rule of a segment, with the buttons to add more. */
export function RuleEditor({
  value,
  onChange,
  ...shared
}: Shared & { value: RuleGroup; onChange: (value: RuleGroup) => void }) {
  return (
    <fieldset disabled={shared.disabled} className="min-w-0">
      <Items {...shared} level={0} group={value} onChange={onChange} />
    </fieldset>
  );
}

/** The rules and groups in one group, and the words between them. */
function Items({
  group,
  level,
  onChange,
  ...shared
}: Shared & { group: RuleGroup; level: number; onChange: (group: RuleGroup) => void }) {
  const text = useWords(segmentWords);
  const box = useRef<HTMLDivElement>(null);
  const { match, rules } = group;
  const change = (index: number, item: Item) =>
    onChange({ ...group, rules: rules.with(index, item) });

  function add(item: Item) {
    onChange({ ...group, rules: [...rules, item] });
    // The next thing to do is to choose what it is about.
    requestAnimationFrame(() => {
      const fields = box.current?.querySelectorAll<HTMLElement>('[data-new-rule] button');
      fields?.item(0)?.focus();
    });
  }
  function remove(index: number) {
    onChange({ ...group, rules: rules.toSpliced(index, 1) });
    // The button that had the focus is gone.
    requestAnimationFrame(() => {
      const buttons = box.current?.querySelectorAll<HTMLElement>(':scope > [data-add] button');
      buttons?.item(0)?.focus();
    });
  }
  /** "Or" is for the whole group. "And not" is only for what comes after it. */
  function join(index: number, value: Join) {
    const plain = ({ not: _, ...item }: Item) => item as Item;
    if (value === 'or') {
      return onChange({ match: 'any', rules: rules.map(plain) });
    }
    const item = sure(rules[index]);
    const next = value === 'and not' ? { ...item, not: true as const } : plain(item);
    onChange({ ...group, match: 'all', rules: rules.with(index, next) });
  }

  return (
    <div ref={box}>
      {rules.map((item, index) => {
        const isNew = !isGroup(item) && !item.on;
        const isWrong =
          shared.tried &&
          !isGroup(item) &&
          !isComplete(
            item,
            shared.about.subjects.find(({ on }) => on === item.on),
          );
        const line = isGroup(item) ? (
          <GroupCard label={text.groupLabel}>
            <Items
              {...shared}
              level={level + 1}
              group={item}
              onChange={(next) => (next.rules.length ? change(index, next) : remove(index))}
            />
          </GroupCard>
        ) : (
          <OneRule
            {...shared}
            rule={item}
            onChange={(next) => change(index, next)}
            onRemove={() => remove(index)}
          />
        );
        return (
          // eslint-disable-next-line react/no-array-index-key -- A row has nothing of its own that stays the same while someone types.
          <Fragment key={index}>
            {index > 0 ? (
              <RuleJoin
                value={match === 'any' ? 'or' : item.not ? 'and not' : 'and'}
                onChange={(value) => join(index, value)}
              />
            ) : (
              // What was in front of it is gone, but the rule still means the same.
              item.not && <p className="py-1.5 ps-4 font-medium text-link">{text.not}</p>
            )}
            <div data-new-rule={isNew || undefined} data-rule-wrong={isWrong || undefined}>
              {level === 0 && !isGroup(item) ? (
                <GroupCard label={text.groupLabel}>{line}</GroupCard>
              ) : (
                line
              )}
            </div>
          </Fragment>
        );
      })}
      {!shared.disabled && (
        <div data-add className={level ? 'py-1' : 'mt-4'}>
          <Row className="gap-2">
            <Button
              type="button"
              kind={level ? 'quiet' : 'second'}
              icon={PlusIcon}
              onClick={() => add(newRule())}
            >
              {level ? text.rule : text.addRule}
            </Button>
            {level < deepest && (
              <Button
                type="button"
                kind={level ? 'quiet' : 'second'}
                icon={PlusIcon}
                onClick={() => add({ match: 'all', rules: [newRule()] })}
              >
                {level ? text.group : text.addGroup}
              </Button>
            )}
          </Row>
        </div>
      )}
    </div>
  );
}

/** One rule on one line: what it is about, the operator and the value. */
function OneRule({
  rule,
  about,
  segmentId,
  tried,
  goneText,
  flat,
  onChange,
  onRemove,
}: Shared & { rule: Rule; onChange: (rule: Rule) => void; onRemove: () => void }) {
  const text = useWords(segmentWords);
  const { language } = useLanguage();
  const titleOf = useTitleOf();
  const subject = about.subjects.find(({ on }) => on === rule.on);
  const isWrong = tried && !isComplete(rule, subject);
  if (rule.on && !subject) {
    return (
      <RuleLine icon={QuestionIcon} label={text.ruleAbout(rule.on)} onRemove={onRemove}>
        <span className={isWrong ? 'text-danger' : undefined}>
          <span className="font-semibold">{text.unknownRule}</span>
          <span className="block text-small text-text-muted">
            {goneText ?? text.unknownRuleText}
          </span>
        </span>
      </RuleLine>
    );
  }

  const groupOf = ({ on, title, plugin }: Subject) =>
    plugin
      ? (plugin.titles[language] ?? plugin.title)
      : on.startsWith('entry:')
        ? text.groupAnswers
        : !on.startsWith('contact:')
          ? text.groupMore
          : title
            ? text.groupFields
            : text.groupPerson;
  const says = (kind: Kind, operator: Operator) =>
    text.operators.of[kind]?.[operator] ?? text.operators.usual[operator];
  const { not } = rule;
  const keep = not && { not };

  function choose(on: string) {
    if (on === rule.on) {
      return;
    }
    const next = sure(about.subjects.find((subject) => subject.on === on));
    onChange({ on, is: sure(operatorsOf(next)[0]), ...keep });
  }
  function say(is: Operator) {
    const stays = inputOf(sure(subject).kind, is) === inputOf(sure(subject).kind, rule.is);
    onChange({ on: rule.on, is, ...(stays && { value: rule.value }), ...keep });
  }

  const aboutField = (
    <span className="w-52 max-sm:w-full">
      <ChoiceField
        hideLabel
        label={text.about}
        placeholder={text.chooseAbout}
        error={tried && !subject ? text.notFinished : undefined}
        value={rule.on}
        options={about.subjects.map((subject) => ({
          ...{ value: subject.on, label: titleOf(subject) },
          group: flat ? undefined : groupOf(subject),
        }))}
        onChange={choose}
      />
    </span>
  );
  if (!subject) {
    return (
      <RuleLine icon={QuestionIcon} label={text.newRule} onRemove={onRemove}>
        {aboutField}
      </RuleLine>
    );
  }
  return (
    <RuleLine
      icon={subject.plugin ? PuzzlePieceIcon : icons[subject.kind]}
      label={text.ruleAbout(titleOf(subject))}
      onRemove={onRemove}
    >
      {aboutField}
      <SelectField
        hideLabel
        label={text.operator}
        value={rule.is}
        options={operatorsOf(subject).map((operator) => ({
          ...{ value: operator, label: says(subject.kind, operator) },
        }))}
        onChange={(is) => say(is as Operator)}
      />
      <Value
        subject={subject}
        rule={rule}
        about={about}
        segmentId={segmentId}
        isWrong={isWrong}
        onChange={(value) => onChange({ ...rule, value })}
      />
    </RuleLine>
  );
}

/**
 * Keeps what someone types, because a number on its way to 0.05 is 0.0 for a moment. As a number, that
 * is 0, and the next digit would make it 5.
 */
function NumberInput({
  value,
  onChange,
  ...props
}: Omit<ComponentProps<typeof NumberField>, 'value' | 'onChange'> & {
  value: unknown;
  onChange: (value?: number) => void;
}) {
  const [typed, setTyped] = useState('');
  const read = (text: string) => (text === '' ? undefined : Number(text));
  return (
    <NumberField
      {...props}
      value={read(typed) === (value ?? undefined) ? typed : String(value ?? '')}
      onChange={({ target }) => {
        setTyped(target.value);
        onChange(read(target.value));
      }}
    />
  );
}

/** What someone fills in after the operator. */
function Value({
  subject,
  rule: { is, value },
  about,
  segmentId,
  isWrong,
  onChange,
}: {
  subject: Subject;
  rule: Rule;
  about: AboutRules;
  segmentId?: string;
  isWrong: boolean;
  onChange: (value?: RuleValue) => void;
}) {
  const text = useWords(segmentWords);
  const titleOf = useTitleOf();
  const stops = useWords(stopWords);
  const wrong = (isEmpty: boolean) => {
    if (isWrong) {
      return isEmpty ? text.notFinished : text.notRight;
    }
  };
  const shared = { hideLabel: true, error: wrong(value === undefined) };
  /** Two values, of which one can still be empty. Then only that one says so. */
  const pair = (Array.isArray(value) ? value : []) as (string | number | null)[];
  const isHalf = pair[0] == null || pair[1] == null;
  const errorOf = (place: number) => {
    const isEmpty = pair[place] == null;
    return { hideLabel: true, error: isHalf && !isEmpty ? undefined : wrong(isEmpty) };
  };
  const both = (index: number, one: string | number | null) =>
    onChange([0, 1].map((place) => (place === index ? one : (pair[place] ?? null))) as RuleValue);

  switch (inputOf(subject.kind, is)) {
    case 'nothing':
      return null;
    case 'text':
      return (
        <Field
          {...shared}
          label={text.value}
          autoComplete="off"
          maxLength={500}
          value={String(value ?? '')}
          onChange={({ target }) => onChange(target.value || undefined)}
        />
      );
    case 'number':
      return (
        <NumberInput {...shared} label={text.value} step="any" value={value} onChange={onChange} />
      );
    case 'count':
      return (
        <NumberInput
          {...shared}
          label={text.number}
          min={1}
          unit={is === 'longer-ago' ? text.daysAgo : text.days}
          value={value}
          onChange={onChange}
        />
      );
    case 'numbers':
      return (
        <>
          <NumberInput
            {...errorOf(0)}
            label={text.from}
            step="any"
            value={pair[0]}
            onChange={(number) => both(0, number ?? null)}
          />
          {text.and}
          <NumberInput
            {...errorOf(1)}
            label={text.until}
            step="any"
            value={pair[1]}
            onChange={(number) => both(1, number ?? null)}
          />
        </>
      );
    case 'day':
      return (
        <DateField
          {...shared}
          anyYear
          label={text.value}
          value={String(value ?? '')}
          onChange={(day) => onChange(day || undefined)}
        />
      );
    case 'days':
      return (
        <>
          <DateField
            {...errorOf(0)}
            anyYear
            label={text.from}
            value={String(pair[0] ?? '')}
            onChange={(day) => both(0, day || null)}
          />
          {text.and}
          <DateField
            {...errorOf(1)}
            anyYear
            label={text.until}
            value={String(pair[1] ?? '')}
            onChange={(day) => both(1, day || null)}
          />
        </>
      );
    case 'field': {
      const fields = about.subjects.filter(
        ({ on, kind }) => on.startsWith('contact:') && kind === subject.kind,
      );
      const isGone = value !== undefined && !fields.some(({ on }) => on === value);
      return (
        <span className="w-64 max-sm:w-full">
          <ChoiceField
            {...shared}
            label={text.contactField}
            placeholder={text.chooseField}
            value={String(value ?? '')}
            options={[
              ...fields.map((field) => ({
                value: field.on,
                label: text.ofContact(`\u2068${titleOf(field)}\u2069`),
              })),
              ...(isGone ? [{ value: String(value), label: text.unknown }] : []),
            ]}
            onChange={onChange}
          />
        </span>
      );
    }
    case 'yes-no':
      return (
        <SelectField
          {...shared}
          label={text.value}
          placeholder=" "
          value={value === undefined ? '' : value ? 'yes' : 'no'}
          options={[
            { value: 'yes', label: text.yes },
            { value: 'no', label: text.no },
          ]}
          onChange={(chosen) => onChange(chosen === 'yes')}
        />
      );
    case 'list': {
      const chosen = (Array.isArray(value) ? value : []) as string[];
      const known = optionsOf(subject, about)
        .filter(({ value }) => value !== segmentId)
        .map((option) =>
          subject.on === 'unsubscribed-cause'
            ? { ...option, label: stops[option.value as 'bounce' | 'spam'] }
            : option,
        );
      // Someone who was deleted, for example. It stays visible, so the rule says what it does.
      const gone = chosen.filter((id) => !known.some(({ value }) => value === id));
      return (
        <span className="w-64 max-sm:w-full">
          <ChoicesField
            {...shared}
            label={text.value}
            values={chosen}
            options={[...known, ...gone.map((value) => ({ value, label: text.unknown }))]}
            onChange={(values) => onChange(values.length ? values : undefined)}
          />
        </span>
      );
    }
  }
}

function optionsOf({ kind, options }: Subject, { tags, owners, segments }: AboutRules) {
  const lists: Partial<Record<Kind, { id: string; name: string }[]>> = {
    ...{ tags, owner: owners, segment: segments },
  };
  return lists[kind]?.map(({ id, name }) => ({ value: id, label: name })) ?? options;
}

/** Whether every rule says something, so it can be saved. */
export const isFinished = ({ rules }: RuleGroup, subjects: Subject[]): boolean =>
  rules.every((item) =>
    isGroup(item)
      ? isFinished(item, subjects)
      : isComplete(
          item,
          subjects.find(({ on }) => on === item.on),
        ),
  );

/** To the first thing that is not finished. Only fields with a message have a description. */
export function focusOnWrong() {
  const wrong = document.querySelector('[data-rule-wrong]');
  const field = wrong?.querySelector<HTMLElement>('[aria-describedby]');
  const buttons = wrong?.querySelectorAll<HTMLElement>('button') ?? [];
  (field ?? [...buttons].at(-1))?.focus();
}
