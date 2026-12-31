import { PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { useMemo } from 'react';

import {
  Button,
  ChoiceField,
  ChoicesField,
  Field,
  IconButton,
  MergeTextField,
  Notice,
  NumberField,
  SelectField,
  TagField,
  useWords,
} from '@vocator/ui-kit';

import type {
  ColleagueSettings,
  FieldChange,
  FieldsSettings,
  NoteSettings,
  OtherSettings,
  OwnerSettings,
  ScoreSettings,
  SegmentSettings,
  SubscriptionSettings,
  TagsSettings,
} from '../../../server/src/campaign-content.ts';
import type { FieldValue } from '../../../server/src/field-types.ts';
import { contactableWords } from '../contacts/contactable-words.ts';
import { contactWords } from '../contacts/words.ts';
import { useMergeSources } from '../emails/merge-fields.ts';
import { ValueField } from '../fields/field-value.tsx';
import { useFields, type ContactField } from '../fields/use-fields.ts';
import { actionWords as formWords } from '../forms/action-words.ts';
import { ScoreChangeFields, newChange } from '../scores/change-fields.tsx';
import { sure } from '../sure.ts';
import { actionWords } from './action-words.ts';
import { useCampaign, type OwnTools } from './context.ts';
import { campaignWords } from './words.ts';

interface Props<Settings> {
  settings: Settings;
  onChange: (change: Partial<Settings>) => void;
  tools: OwnTools;
}

const pick = <Key extends string>(words: Record<Key, string>) =>
  Object.entries<string>(words).map(([value, label]) => ({ value: value as Key, label }));
const named = (list: { id: string; name: string }[]) =>
  list.map(({ id, name }) => ({ value: id, label: name }));
const without = (tags: string[], others: string[]) =>
  tags.filter((tag) => !others.some((other) => other.toLowerCase() === tag.toLowerCase()));

/** What can be filled in here. The links of an email have no use outside of one. */
export function useSources() {
  const { id, isSpam } = useCampaign();
  const { fields } = useMergeSources({ campaign: id });
  return useMemo(
    () => fields.filter(({ id }) => (isSpam ? id.startsWith('entry:') : !id.startsWith('email:'))),
    [fields, isSpam],
  );
}

/** Every field that a step can change, with the names that each contact has in front. */
function useChangeable() {
  const { data } = useFields();
  const text = useWords(contactWords);
  return useMemo(() => {
    const main = [
      ...[{ name: 'first_name', title: text.firstName, type: 'text' as const }],
      ...[{ name: 'last_name', title: text.lastName, type: 'text' as const }],
      ...[{ name: 'phone', title: text.phone, type: 'phone' as const }],
    ].map((field): ContactField => ({
      ...{ ...field, id: field.name, description: '', groupId: '', required: false },
      ...{ isUnique: false, searchable: false, sensitive: false, options: [] },
      ...{ pluginType: null, pluginTitle: null },
    }));
    return data && [...main, ...data.fields];
  }, [data, text]);
}

const isText = (type: ContactField['type']) => type === 'text' || type === 'long-text';

/** What can happen to a field of this type. */
const waysFor = ({ type, required }: ContactField) =>
  ([isText(type) ? 'text' : 'set', 'copy', 'add', 'now', 'empty'] as const).filter(
    (way) =>
      (way !== 'add' || type === 'number') &&
      (way !== 'now' || type === 'date' || type === 'date-time') &&
      (way !== 'empty' || !required),
  );

function changeOf(field: string, how: FieldChange['how']): FieldChange {
  if (how === 'text') {
    return { field, how, text: [] };
  }
  if (how === 'copy') {
    return { field, how, from: '' };
  }
  if (how === 'add') {
    return { field, how, amount: 1 };
  }
  if (how === 'now') {
    return { field, how, days: 0 };
  }
  return how === 'empty' ? { field, how } : { field, how, value: null };
}

export function ScoreFields({ settings: { changes }, onChange, tools }: Props<ScoreSettings>) {
  return (
    <ScoreChangeFields
      changes={changes.length ? changes : [newChange()]}
      scores={tools.scores}
      onChange={(changes) => onChange({ changes })}
    />
  );
}

/** There is nothing to choose, so it only says what goes with the contact. */
export function DeleteFields() {
  return <Notice tone="bad">{useWords(actionWords).deleteText}</Notice>;
}

export function ChangeFields({ settings: { changes }, onChange }: Props<FieldsSettings>) {
  const text = useWords(actionWords);
  const fields = useChangeable();
  const sources = useSources();
  if (!fields) {
    return null;
  }
  const shown = changes.length ? changes : [changeOf('', 'set')];
  const put = (index: number, change: FieldChange) =>
    onChange({ changes: shown.with(index, change) });
  return (
    <>
      <ul aria-label={text.kinds.fields} className="flex flex-col gap-3">
        {shown.map((change, index) => {
          const field = fields.find(({ name }) => name === change.field);
          return (
            // eslint-disable-next-line react/no-array-index-key -- A row has nothing of its own that stays the same while someone types.
            <li key={index} className="flex flex-col gap-4 rounded-control bg-surface-tint p-4">
              <div className="flex items-end gap-2">
                <div className="min-w-0 grow">
                  <ChoiceField
                    label={text.field}
                    placeholder={text.choose}
                    options={fields.map(({ name, title }) => ({ value: name, label: title }))}
                    value={field ? change.field : ''}
                    onChange={(name) => {
                      const next = sure(fields.find((field) => field.name === name));
                      // Another field can have another type, so the value of the last one goes.
                      const how =
                        waysFor(next).find((way) => way === change.how) ?? sure(waysFor(next)[0]);
                      put(index, changeOf(name, how));
                    }}
                  />
                </div>
                {shown.length > 1 && (
                  <IconButton
                    type="button"
                    icon={TrashIcon}
                    label={text.removeField(`\u2068${field?.title ?? text.aField}\u2069`)}
                    onClick={() => onChange({ changes: shown.toSpliced(index, 1) })}
                  />
                )}
              </div>
              {field && (
                <OneChange
                  {...{ change, field, sources }}
                  onChange={(change) => put(index, change)}
                />
              )}
            </li>
          );
        })}
      </ul>
      {shown.length < 20 && (
        <Button
          type="button"
          kind="quiet"
          size="small"
          icon={PlusIcon}
          className="self-start"
          onClick={() => onChange({ changes: [...shown, changeOf('', 'set')] })}
        >
          {text.addField}
        </Button>
      )}
    </>
  );
}

const partsOf = (value: unknown) => (value ? [{ type: 'text' as const, text: String(value) }] : []);

function OneChange({
  change: given,
  field,
  sources,
  onChange,
}: {
  change: FieldChange;
  field: ContactField;
  sources: { id: string; label: string; group?: string }[];
  onChange: (change: FieldChange) => void;
}) {
  const text = useWords(actionWords);
  const ways = waysFor(field);
  // Through the API, a text can also be a value without merge tags.
  const change: FieldChange =
    given.how === 'set' && isText(field.type)
      ? { ...{ field: given.field, how: 'text' }, text: partsOf(given.value) }
      : given;
  return (
    <>
      <SelectField
        label={text.how}
        options={ways.map((value) => ({ value, label: text.hows[value] }))}
        value={change.how}
        onChange={(how) => onChange(changeOf(change.field, how as FieldChange['how']))}
      />
      {change.how === 'set' && (
        <ValueField
          field={{ ...field, title: text.value, description: '' }}
          value={change.value as FieldValue | null}
          onChange={(value) => onChange({ ...change, value })}
        />
      )}
      {change.how === 'text' && (
        <MergeTextField
          multiline={field.type === 'long-text'}
          label={text.value}
          hint={text.valueHint}
          fields={sources}
          value={change.text}
          onChange={(text) => onChange({ ...change, text })}
        />
      )}
      {change.how === 'copy' && (
        <ChoiceField
          label={text.from}
          hint={text.fromHint}
          placeholder={text.choose}
          options={sources
            .filter(({ id }) => !id.endsWith('.value') && id !== `contact:${field.name}`)
            .map(({ id, label, group }) => ({ value: id, label, group }))}
          value={change.from}
          onChange={(from) => onChange({ ...change, from })}
        />
      )}
      {change.how === 'add' && (
        <NumberField
          label={text.amount}
          hint={text.amountHint}
          step="any"
          value={change.amount || ''}
          onChange={({ target }) => onChange({ ...change, amount: Number(target.value) || 0 })}
        />
      )}
      {change.how === 'now' && (
        <NumberField
          label={text.days}
          hint={text.daysHint}
          min={-1000}
          max={1000}
          value={change.days}
          onChange={({ target }) => {
            const days = Math.trunc(Number(target.value)) || 0;
            onChange({ ...change, days: Math.min(1000, Math.max(-1000, days)) });
          }}
        />
      )}
    </>
  );
}

export function TagsFields({
  settings: { add, remove },
  onChange,
  tools: { tags },
}: Props<TagsSettings>) {
  const text = useWords(formWords);
  return (
    <>
      <TagField
        label={text.tagsToAdd}
        hint={text.tagsHint}
        values={add}
        suggestions={tags}
        onChange={(add) => onChange({ add, remove: without(remove, add) })}
      />
      <TagField
        label={text.tagsToRemove}
        values={remove}
        suggestions={tags}
        onChange={(remove) => onChange({ remove, add: without(add, remove) })}
      />
    </>
  );
}

export function OwnerFields({ settings: { way, users }, onChange, tools }: Props<OwnerSettings>) {
  const text = useWords(actionWords);
  return (
    <>
      <SelectField
        label={text.owner}
        options={pick(text.ownerWays)}
        value={way}
        onChange={(way) => {
          const kept = way === 'none' ? [] : way === 'one' ? users.slice(0, 1) : users;
          onChange({ way: way as OwnerSettings['way'], users: kept });
        }}
      />
      {way === 'one' && (
        <ChoiceField
          label={text.colleague}
          placeholder={text.choose}
          options={named(tools.users)}
          value={users[0] ?? ''}
          onChange={(user) => onChange({ users: [user] })}
        />
      )}
      {way === 'turn' && (
        <ChoicesField
          label={text.colleagues}
          hint={text.turnHint}
          placeholder={text.choose}
          options={named(tools.users)}
          values={users}
          onChange={(users) => onChange({ users })}
        />
      )}
    </>
  );
}

export function SegmentFields({
  settings: { way, segment },
  onChange,
  tools: { segments },
}: Props<SegmentSettings>) {
  const text = useWords(formWords);
  return (
    <>
      <SelectField
        label={text.way}
        options={pick(text.ways)}
        value={way}
        onChange={(way) => onChange({ way: way as SegmentSettings['way'] })}
      />
      {segments.length ? (
        <ChoiceField
          label={text.segment}
          hint={text.segmentHint}
          placeholder={text.choose}
          options={named(segments)}
          value={segment ?? ''}
          onChange={(segment) => onChange({ segment })}
        />
      ) : (
        <Notice title={text.noSegments} />
      )}
    </>
  );
}

export function SubscriptionFields({
  settings: { way, reason = '' },
  onChange,
}: Props<SubscriptionSettings>) {
  const text = useWords(actionWords);
  const { details, reasonHints, ...own } = useWords(contactableWords);
  return (
    <>
      <SelectField
        label={text.subscription}
        hint={details[way]}
        options={pick(text.subscriptions)}
        value={way}
        onChange={(way) => onChange({ way: way as SubscriptionSettings['way'] })}
      />
      <Field
        label={way === 'subscribed' ? own.reason : own.reasonOptional}
        hint={reasonHints[way]}
        autoComplete="off"
        maxLength={500}
        value={reason}
        onChange={({ target }) => onChange({ reason: target.value || undefined })}
      />
    </>
  );
}

export function NoteFields({ settings, onChange }: Props<NoteSettings>) {
  const text = useWords(actionWords);
  return (
    <MergeTextField
      multiline
      label={text.note}
      hint={text.noteHint}
      fields={useSources()}
      value={settings.text}
      onChange={(text) => onChange({ text })}
    />
  );
}

export function ColleagueFields({ settings, onChange, tools }: Props<ColleagueSettings>) {
  const text = useWords(actionWords);
  const { to, user = '', address = '', language } = settings;
  const { isSpam } = useCampaign();
  return (
    <>
      <SelectField
        label={text.to}
        hint={to === 'owner' ? text.ownerHint : to === 'address' ? text.addressHint : undefined}
        options={pick(text.tos).filter(({ value }) => !isSpam || value !== 'owner' || to === value)}
        value={to}
        onChange={(to) => onChange({ to: to as ColleagueSettings['to'] })}
      />
      {to === 'user' && (
        <ChoiceField
          label={text.colleague}
          placeholder={text.choose}
          options={named(tools.users)}
          value={user}
          onChange={(user) => onChange({ user })}
        />
      )}
      {to === 'address' && (
        <Field
          type="email"
          label={text.address}
          autoComplete="off"
          maxLength={254}
          value={address}
          onChange={({ target }) => onChange({ address: target.value.trim() || undefined })}
        />
      )}
      <MergeTextField
        multiline
        label={text.message}
        hint={text.noteHint}
        fields={useSources()}
        value={settings.text}
        onChange={(text) => onChange({ text })}
      />
      <SelectField
        label={text.language}
        options={[
          { value: 'en', label: 'English' },
          { value: 'nl', label: 'Nederlands' },
        ]}
        value={language}
        onChange={(language) => onChange({ language: language as 'en' | 'nl' })}
      />
    </>
  );
}

/** This campaign or another one, for the steps that start and leave one. */
function WhichCampaign({
  settings: { other, campaign = '' },
  onChange,
  tools: { campaigns },
}: Props<OtherSettings>) {
  const text = useWords(actionWords);
  const { id } = useCampaign();
  const others = campaigns.filter((campaign) => campaign.id !== id);
  return (
    <>
      <SelectField
        label={text.which}
        options={pick(text.whiches)}
        value={other ? 'other' : 'this'}
        onChange={(which) =>
          onChange({ other: which === 'other' ? true : undefined, campaign: undefined })
        }
      />
      {other &&
        (others.length ? (
          <ChoiceField
            label={text.campaign}
            placeholder={text.choose}
            options={named(others)}
            value={campaign}
            onChange={(campaign) => onChange({ campaign })}
          />
        ) : (
          <Notice title={text.noCampaigns} />
        ))}
    </>
  );
}

export function StartFields(props: Props<OtherSettings>) {
  const text = useWords(actionWords);
  return (
    <>
      <WhichCampaign {...props} />
      <p className="text-text-muted">
        {props.settings.other ? text.startOther : text.startThis} {text.circle}
      </p>
    </>
  );
}

export function LeaveFields(props: Props<OtherSettings>) {
  const text = useWords(actionWords);
  const { leaveText } = useWords(campaignWords);
  return (
    <>
      <WhichCampaign {...props} />
      <p className="text-text-muted">{props.settings.other ? text.leaveOther : leaveText}</p>
    </>
  );
}
