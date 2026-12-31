import { PlusIcon, TrashIcon } from '@phosphor-icons/react';

import { useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  ChoiceField,
  Field,
  FieldFrame,
  IconButton,
  Notice,
  SelectField,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import {
  campaignLimits,
  type CampaignField,
  type Did,
  type ResponseSettings,
  type Same,
  type UntilSettings,
} from '../../../server/src/campaign-content.ts';
import type { FollowedEmail } from '../../../server/src/campaign-responses.ts';
import { newId } from '../emails/draft.ts';
import { BrokenSegments } from '../segments/broken-segments.tsx';
import { segmentWords } from '../segments/words.ts';
import { sure } from '../sure.ts';
import { useCampaign, type OwnTools } from './context.ts';
import { eventWords } from './event-words.ts';
import { PathCard } from './path-fields.tsx';
import { RulesField } from './rules-field.tsx';
import { AmountFields } from './time-fields.tsx';
import { responseNames } from './wait-steps.ts';
import { waitWords } from './wait-words.ts';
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

/** An email that can come before this step. */
function EmailStepField({
  step,
  sent,
  onChange,
}: {
  step?: string;
  sent: OwnTools['sent'];
  onChange: (step: string) => void;
}) {
  const text = useWords(waitWords);
  const { before = [] } = useCampaign();
  const options = named(sent.filter(({ id }) => before.some((step) => step.id === id)));
  if (!options.length) {
    return <Notice title={text.noEmails} />;
  }
  return (
    <SelectField
      label={text.email}
      placeholder={text.chooseEmail}
      options={options}
      value={options.some(({ value }) => value === step) ? sure(step) : ''}
      onChange={onChange}
    />
  );
}

/** What someone did with the email, and with which link. */
function DidFields({
  value: { did, link },
  email,
  onChange,
}: {
  value: Did;
  /** The email of the step that someone chose. */
  email?: string;
  onChange: (did: Did) => void;
}) {
  const text = useWords(waitWords);
  return (
    <>
      <SelectField
        label={text.did}
        hint={did === 'opened' ? text.openedHint : undefined}
        options={pick(text.dids)}
        value={did}
        onChange={(did) => onChange({ did: did as Did['did'], link: undefined })}
      />
      {did === 'link' && email && (
        <LinkField key={email} {...{ email, link }} onChange={(link) => onChange({ did, link })} />
      )}
    </>
  );
}

function LinkField({
  email,
  link,
  onChange,
}: {
  email: string;
  link?: string;
  onChange: (link: string) => void;
}) {
  const text = useWords(waitWords);
  const { data, error } = useApi<FollowedEmail>(`/campaigns/followed/${email}`);
  if (error) {
    return <Notice tone="bad" title={text.linksFailed} />;
  }
  if (data && !data.links.length) {
    return <Notice title={text.noLinks} />;
  }
  const links = data?.links ?? [];
  // Someone fixed the link after they chose it here.
  const now = link && (links.includes(link) ? link : data?.former[link]);
  return (
    <ChoiceField
      label={text.link}
      placeholder={text.chooseLink}
      options={links.map((link) => ({ value: link, label: link }))}
      value={now && links.includes(now) ? now : ''}
      onChange={onChange}
    />
  );
}

/** The email that the chosen step sends. */
function useEmail(step?: string) {
  const { before = [] } = useCampaign();
  return before.find(({ id }) => id === step)?.settings.email as string | undefined;
}

export function ResponseFields({ settings, onChange, tools: { sent } }: Props<ResponseSettings>) {
  const text = useWords(waitWords);
  const own = useWords(campaignWords);
  const { language } = useLanguage();
  const email = useEmail(settings.step);
  const { step, paths, elseName } = settings;
  const names = responseNames(settings, language, own.everyoneElse);
  const change = (index: number, part: Partial<ResponseSettings['paths'][number]>) =>
    onChange({ paths: paths.with(index, { ...sure(paths[index]), ...part }) });
  return (
    <>
      <EmailStepField {...{ step, sent }} onChange={(step) => onChange({ step })} />
      <section aria-label={own.paths} className="flex flex-col gap-3">
        <p className="text-small text-text-muted">{text.responseText}</p>
        <ol className="flex flex-col gap-3">
          {paths.map(({ id, name, did, link }, index) => (
            <PathCard
              key={id}
              title={sure(names[index])}
              name={name}
              onName={(name) => change(index, { name })}
              onRemove={
                paths.length > 1 ? () => onChange({ paths: paths.toSpliced(index, 1) }) : undefined
              }
            >
              <DidFields
                value={{ did, link }}
                email={email}
                onChange={(did) => change(index, did)}
              />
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
            onClick={() => onChange({ paths: [...paths, { id: newId(), did: 'opened' }] })}
          >
            {own.addPath}
          </Button>
        )}
      </section>
    </>
  );
}

const plugin = 'plugin/';

/**
 * The fields for a step that waits until something happens, with the longest time that it waits.
 */
export function UntilFields({ settings, onChange, tools }: Props<UntilSettings>) {
  const text = useWords(waitWords);
  const { misses } = useWords(segmentWords);
  const own = useWords(campaignWords);
  const { choices } = useCampaign();
  const { amount, unit } = settings;
  const email = useEmail(settings.for === 'email' ? settings.step : undefined);
  const isGone =
    settings.for === 'plugin' && !tools.happenings.some(({ id }) => id === settings.start);
  const happenings = [
    ...named(tools.happenings),
    ...(isGone
      ? [
          {
            value: settings.start,
            label: text.gonePlugin(settings.pluginName ?? sure(settings.start.split(':')[0])),
          },
        ]
      : []),
  ];
  function choose(kind: string) {
    const limit = { amount, unit };
    if (kind === 'email') {
      onChange({ for: kind, did: 'clicked', ...limit });
    } else if (kind === 'form' || kind === 'segment') {
      onChange({ for: kind, ...limit });
    } else if (kind === 'page') {
      onChange({ for: kind, is: 'is', page: '', ...limit });
    } else if (kind === 'event') {
      onChange({ for: kind, event: 'event', is: 'any', text: '', ...limit });
    } else if (kind === 'contact') {
      onChange({ for: kind, rules: { match: 'all', rules: [] }, ...limit });
    } else {
      const start = kind.slice(plugin.length);
      const pluginName = choices.starts.find(({ id }) => id === start)?.plugin.title;
      onChange({ for: 'plugin', start, pluginName, ...limit });
    }
  }
  return (
    <>
      <p className="text-small text-text-muted">{text.untilText}</p>
      <SelectField
        label={text.what}
        options={[
          ...pick(text.whats),
          ...happenings.map(({ value, label }) => ({
            ...{ value: `${plugin}${value}`, label, group: text.ofPlugins },
          })),
        ]}
        value={settings.for === 'plugin' ? `${plugin}${settings.start}` : settings.for}
        onChange={choose}
      />
      {settings.for === 'email' && (
        <>
          <EmailStepField
            step={settings.step}
            sent={tools.sent}
            onChange={(step) => onChange({ step })}
          />
          <DidFields value={settings} email={email} onChange={onChange} />
        </>
      )}
      {settings.for === 'form' && (
        <>
          <ChoiceField
            label={own.form}
            hint={text.formHint}
            placeholder={own.chooseForm}
            options={choices.forms.map(({ id, name, published }) => ({
              ...{ value: id, label: name },
              ...(!published && { detail: own.formNotPublished }),
            }))}
            value={choices.forms.some(({ id }) => id === settings.form) ? sure(settings.form) : ''}
            // Another form has other questions.
            onChange={(form) => onChange({ form, same: undefined })}
          />
          {settings.form && (
            <SameFields
              same={settings.same}
              label={text.value}
              values={(choices.forms.find(({ id }) => id === settings.form)?.fields ?? []).map(
                ({ id, title }) => ({ value: id.slice('entry:'.length), label: title }),
              )}
              fields={tools.fields}
              onChange={(same) => onChange({ same })}
            />
          )}
        </>
      )}
      {settings.for === 'segment' && (
        <>
          <ChoiceField
            label={own.segment}
            hint={text.segmentHint}
            placeholder={own.chooseSegment}
            options={tools.segments.map(({ id, name, broken }) => ({
              ...{ value: id, label: name },
              ...(broken && { detail: misses }),
            }))}
            value={
              tools.segments.some(({ id }) => id === settings.segment) ? sure(settings.segment) : ''
            }
            onChange={(segment) => onChange({ segment })}
          />
          <BrokenSegments segments={tools.segments} chosen={[settings.segment]} />
        </>
      )}
      {settings.for === 'page' && (
        <>
          <SelectField
            label={text.page}
            options={pick(text.pageIs)}
            value={settings.is}
            onChange={(is) => onChange({ is: is as typeof settings.is })}
          />
          <Field
            label={text.address}
            hint={text.pageHint}
            autoComplete="off"
            dir="ltr"
            maxLength={500}
            value={settings.page}
            onChange={({ target }) => onChange({ page: target.value })}
          />
        </>
      )}
      {settings.for === 'event' && (
        <>
          <SelectField
            label={text.happens}
            hint={text.eventsHint}
            options={pick(text.events)}
            value={settings.event}
            // The text was about something else.
            onChange={(event) =>
              onChange({ event: event as typeof settings.event, is: 'any', text: '' })
            }
          />
          <SelectField
            label={text.about[settings.event]}
            options={pick(text.aboutIs)}
            value={settings.is}
            onChange={(is) =>
              onChange({ is: is as typeof settings.is, ...(is === 'any' && { text: '' }) })
            }
          />
          {settings.is !== 'any' && (
            <Field
              hideLabel
              label={text.textOf(text.about[settings.event])}
              autoComplete="off"
              maxLength={500}
              value={settings.text}
              onChange={({ target }) => onChange({ text: target.value })}
            />
          )}
        </>
      )}
      {settings.for === 'contact' && (
        <RulesField
          {...{ label: text.rules, hint: text.rulesHint, none: text.noRules }}
          {...{ intro: text.rulesText, goneText: text.rulesGone, rules: settings.rules }}
          onChange={(rules) => rules && onChange({ rules })}
        />
      )}
      {settings.for === 'plugin' && (
        <>
          <p className="text-small text-text-muted">{text.eventHint}</p>
          <SameFields
            same={settings.same}
            label={text.given}
            values={(choices.starts.find(({ id }) => id === settings.start)?.fields ?? []).map(
              ({ id, title, titles }) => ({
                ...{ value: id.slice('start:'.length), label: titles[tools.language] ?? title },
              }),
            )}
            fields={tools.fields}
            onChange={(same) => onChange({ same })}
          />
        </>
      )}
      <FieldFrame group label={text.limit}>
        {() => <AmountFields value={{ amount, unit }} onChange={onChange} />}
      </FieldFrame>
    </>
  );
}

/** Pairs that have to be the same, such as the course of this form and that of the start. */
function SameFields({
  same = [],
  label,
  values,
  fields,
  onChange,
}: {
  same?: Same[];
  label: string;
  values: { value: string; label: string }[];
  fields: Pick<CampaignField, 'id' | 'title'>[];
  onChange: (same?: Same[]) => void;
}) {
  const text = useWords(waitWords);
  const own = useWords(campaignWords);
  const event = useWords(eventWords);
  const { number } = useLanguage();
  const others = fields
    .filter(({ id }) => /^(entry|start|event|contact):/.test(id))
    .map(({ id, title }) => ({
      ...{ value: id, label: title },
      group: id.startsWith('contact:')
        ? own.ofContact
        : id.startsWith('start:')
          ? own.ofStart
          : id.startsWith('event:')
            ? event.ofEvent
            : own.ofEntry,
    }));
  if (!same.length && !(values.length && others.length)) {
    return null;
  }
  const change = (index: number, part: Partial<Same>) =>
    onChange(same.with(index, { ...sure(same[index]), ...part }));
  return (
    <section aria-label={text.same} className="flex flex-col items-start gap-3">
      <div>
        <p className="font-semibold">{text.same}</p>
        <p className="text-small text-text-muted">{text.sameHint}</p>
      </div>
      {same.length > 0 && (
        <ol className="flex w-full flex-col gap-3">
          {same.map(({ value, as }, index) => (
            <li
              // eslint-disable-next-line react/no-array-index-key -- A row has nothing of its own that stays the same while someone types.
              key={index}
              aria-label={text.sameOf(number(index + 1))}
              className="flex flex-col gap-3 rounded-control bg-surface-tint p-3.5 forced-colors:border"
            >
              <div className="flex items-end gap-1">
                <div className="min-w-0 grow">
                  <SelectField
                    label={label}
                    placeholder={text.choose}
                    options={values}
                    value={values.some((one) => one.value === value) ? value : ''}
                    onChange={(value) => change(index, { value })}
                  />
                </div>
                <IconButton
                  type="button"
                  icon={TrashIcon}
                  label={text.removeSame(number(index + 1))}
                  onClick={() => {
                    const rest = same.toSpliced(index, 1);
                    onChange(rest.length ? rest : undefined);
                  }}
                />
              </div>
              <SelectField
                label={text.as}
                placeholder={text.choose}
                options={others}
                value={others.some((one) => one.value === as) ? as : ''}
                onChange={(as) => change(index, { as })}
              />
            </li>
          ))}
        </ol>
      )}
      {same.length < 5 && (
        <Button
          type="button"
          kind="quiet"
          size="small"
          icon={PlusIcon}
          onClick={() => onChange([...same, { value: '', as: 'entry:' }])}
        >
          {text.addSame}
        </Button>
      )}
    </section>
  );
}
