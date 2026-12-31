import {
  CalendarBlankIcon,
  ChartLineUpIcon,
  CheckSquareIcon,
  FunnelSimpleIcon,
  EnvelopeSimpleIcon,
  GlobeIcon,
  HashIcon,
  LightningIcon,
  ListBulletsIcon,
  PathIcon,
  PlusIcon,
  PuzzlePieceIcon,
  QuestionIcon,
  TagIcon,
  TextTIcon,
  UserIcon,
} from '@phosphor-icons/react';
import { Fragment, useRef } from 'react';

import {
  Button,
  ChoiceField,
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
  type Subject,
} from '../../../server/src/rules.ts';
import { sure } from '../sure.ts';
import { EventRule } from './event-rule.tsx';
import { useTitleOf } from './rule-titles.ts';
import { Value } from './rule-value.tsx';
import type { AboutRules } from './use-segments.ts';
import { closedWords, isAboutScore, segmentWords } from './words.ts';

type Item = Rule | RuleGroup;

/** A rule that someone still has to choose something for. */
const newRule = (): Rule => ({ on: '', is: 'is' });
export const noRules: RuleGroup = { match: 'all', rules: [] };

const icons: Record<Kind, Icon> = {
  ...{ text: TextTIcon, number: HashIcon, date: CalendarBlankIcon, 'date-time': CalendarBlankIcon },
  ...{ 'yes-no': CheckSquareIcon, choice: ListBulletsIcon, choices: ListBulletsIcon },
  ...{ tags: TagIcon, owner: UserIcon, segment: FunnelSimpleIcon, campaign: PathIcon },
  event: LightningIcon,
};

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
        : on.startsWith('email:')
          ? text.groupEmails
          : on.startsWith('visit:')
            ? text.groupVisits
            : isAboutScore(on)
              ? text.groupScores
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
    const is = sure(operatorsOf(next)[0]);
    onChange({ on, is, ...(next.kind === 'event' && { value: 1 }), ...keep });
  }
  function say(is: Operator) {
    const stays = inputOf(sure(subject).kind, is) === inputOf(sure(subject).kind, rule.is);
    onChange({ on: rule.on, is, ...(stays && { value: rule.value }), ...keep });
  }

  const aboutField = (
    <span className="w-60 max-sm:w-full">
      <ChoiceField
        hideLabel
        label={text.about}
        placeholder={text.chooseAbout}
        error={tried && !subject ? text.notFinished : undefined}
        value={rule.on}
        options={about.subjects
          .filter(({ closed }) => !closed)
          .map((subject) => ({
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
  if (subject.kind === 'event') {
    const icon = subject.plugin
      ? PuzzlePieceIcon
      : subject.on.startsWith('email:')
        ? EnvelopeSimpleIcon
        : subject.on.startsWith('visit:')
          ? GlobeIcon
          : icons.event;
    return (
      <EventRule {...{ rule, subject, about, isWrong, icon, onChange, onRemove }}>
        {aboutField}
      </EventRule>
    );
  }
  const icon = subject.plugin
    ? PuzzlePieceIcon
    : isAboutScore(subject.on)
      ? ChartLineUpIcon
      : icons[subject.kind];
  if (subject.closed) {
    return (
      <RuleLine icon={icon} label={text.ruleAbout(titleOf(subject))} onRemove={onRemove}>
        <span>
          <span className="font-semibold">{titleOf(subject)}</span>
          <span className="block text-small text-text-muted">{closedWords(text, subject.on)}</span>
        </span>
      </RuleLine>
    );
  }
  return (
    <RuleLine icon={icon} label={text.ruleAbout(titleOf(subject))} onRemove={onRemove}>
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
