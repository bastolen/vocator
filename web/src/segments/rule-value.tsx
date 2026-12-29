import { useState, type ComponentProps } from 'react';

import {
  ChoiceField,
  ChoicesField,
  DateField,
  Field,
  NumberField,
  SelectField,
  useWords,
} from '@vocator/ui-kit';

import {
  inputOf,
  type Kind,
  type Rule,
  type RuleValue,
  type Subject,
} from '../../../server/src/rules.ts';
import { stopWords } from '../contacts/contactable-words.ts';
import { useTitleOf } from './rule-titles.ts';
import type { AboutRules } from './use-segments.ts';
import { segmentWords } from './words.ts';

/**
 * Keeps what someone types, because a number on its way to 0.05 is 0.0 for a moment. As a number, that
 * is 0, and the next digit would make it 5.
 */
export function NumberInput({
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
export function Value({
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
    // An event has fields of its own.
    case 'times':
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
