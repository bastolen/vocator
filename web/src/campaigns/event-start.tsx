import { ArrowClockwiseIcon, PlusIcon, XIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Code,
  Dialog,
  Field,
  IconButton,
  More,
  Notice,
  SelectField,
  Stack,
  TextArea,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import {
  eventTypes,
  type CampaignStart,
  type EventType,
} from '../../../server/src/campaign-content.ts';
import { eventFieldsOf, type EventField } from '../../../server/src/campaign-event-fields.ts';
import type { CampaignEvent } from '../../../server/src/campaigns.ts';
import { fieldWords } from '../fields/words.ts';
import { sure } from '../sure.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { useCampaign } from './context.ts';
import { eventWords } from './event-words.ts';
import { campaignWords } from './words.ts';

type EventStart = Extract<CampaignStart, { type: 'event' }>;

const samples: Record<EventType, string | number | boolean> = {
  ...{ text: 'text', number: 1, date: '2027-03-04', 'yes-no': true },
  'date-time': '2027-03-04T09:30:00Z',
};

/** The names as nested data again, with invented values. Nothing in it is about a real person. */
export function exampleOf(fields: Pick<EventField, 'title' | 'type'>[]): object {
  const data: Record<string, unknown> = {};
  for (const { title, type } of fields) {
    const keys = title.split('.');
    // How many items a list has is not something to send.
    if (
      keys.at(-1) === 'count' &&
      fields.some((one) => one.title.startsWith(`${title.slice(0, -5)}1`))
    ) {
      continue;
    }
    let place = data;
    for (const key of keys.slice(0, -1)) {
      const inner = Object.hasOwn(place, key) ? place[key] : undefined;
      place = (
        inner && typeof inner === 'object' ? inner : (place[key] = Object.create(null))
      ) as typeof data;
    }
    place[sure(keys.at(-1))] = samples[type];
  }
  return asLists(data) as object;
}
const asLists = (value: unknown): unknown => {
  if (!value || typeof value !== 'object') {
    return value;
  }
  const entries = Object.entries(value).map(([key, inner]) => [key, asLists(inner)] as const);
  return entries.length && entries.every(([key], index) => key === String(index + 1))
    ? entries.map(([, inner]) => inner)
    : Object.fromEntries(entries);
};

const some = 12;

interface Props {
  start: EventStart;
  onChange: (start: EventStart) => void;
  event?: CampaignEvent;
  mayEdit: boolean;
}

/** Where another system sends its requests. */
export function EventAddress({ start, event }: Pick<Props, 'start' | 'event'>) {
  const text = useWords(eventWords);
  const { may } = useUser();
  const { id } = useCampaign();
  const fields = eventFieldsOf(event?.names ?? [], start);
  const address = `${location.origin}/api/v1/campaigns/${id}/runs`;
  const data = fields.length
    ? exampleOf(fields.slice(0, some))
    : { order: { number: '7001', total: 49.95 } };
  const body = JSON.stringify({ contact: { email: 'eva@example.com' }, data }, null, 2);
  const example = [
    `curl ${address} \\`,
    '  -H "Authorization: Bearer YOUR_KEY" \\',
    '  -H "Content-Type: application/json" \\',
    '  -H "Idempotency-Key: ORDER_NUMBER" \\',
    `  -d '${body}'`,
  ].join('\n');

  return (
    <section aria-label={text.how} className="flex flex-col gap-3">
      <div>
        <h3 className="font-semibold">{text.how}</h3>
        <p className="text-small text-text-muted">{text.howText}</p>
      </div>
      <Code stacked label={text.copyAddress}>
        {address}
      </Code>
      <More title={text.example} flush>
        <Code stacked label={text.copyExample}>
          {example}
        </Code>
      </More>
      <p className="text-small text-text-muted">{text.key}</p>
      {may('apps.view') && (
        <Button kind="second" size="small" to="/settings/api" className="self-start">
          {text.openApps}
        </Button>
      )}
    </section>
  );
}

/** What the steps can use of the requests. */
export function EventData({ start, onChange, event, mayEdit }: Props) {
  const text = useWords(eventWords);
  const own = useWords(campaignWords);
  const { types } = useWords(fieldWords);
  const { number, date } = useLanguage();
  const { refresh, timeZone } = useCampaign();
  const { busy, run, problem } = useTask();
  const moment = (at: string | Date) =>
    date(at, { dateStyle: 'long', timeStyle: 'short', timeZone });
  const [isAll, setAll] = useState(false);
  const [asked, setAsked] = useState<'paste' | 'name'>();
  const fields = eventFieldsOf(event?.names ?? [], start);
  const learned = new Set(event?.names.map(({ name }) => name));
  const typed = start.types ?? [];

  function setTypes(types: NonNullable<EventStart['types']>) {
    onChange({ ...start, types: types.length ? types : undefined });
  }
  const without = (name: string) => typed.filter((one) => one.name !== name);

  return (
    <>
      <section aria-label={text.data} className="rounded-control bg-surface-tint p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-semibold">{text.data}</h3>
          <Button
            type="button"
            kind="quiet"
            size="small"
            icon={ArrowClockwiseIcon}
            busy={busy}
            onClick={() => run(refresh)}
          >
            {text.refresh}
          </Button>
        </div>
        <p className="text-small text-text-muted">
          {fields.length ? text.dataText : text.noData}
          {event?.at && Object.keys(event.examples).length > 0 && ` ${text.last(moment(event.at))}`}
        </p>
        {problem && <Notice tone="bad">{problem}</Notice>}
        <ul className="mt-4 flex flex-col gap-5">
          {(isAll ? fields : fields.slice(0, some)).map(({ id, title, type }) => (
            <li key={id} className="flex items-end gap-2">
              <div className="min-w-0 grow">
                <p className="mb-1.5 wrap-anywhere">
                  <bdi className="font-medium">{title}</bdi>
                  {event?.examples[title] !== undefined && (
                    <span className="line-clamp-2 text-small">
                      {text.exampleOf(`\u2068${event.examples[title]}\u2069`)}
                    </span>
                  )}
                  <span className="block text-small text-text-muted">
                    {own.tag(`\u2068{{${id}}}\u2069`)}
                  </span>
                </p>
                <SelectField
                  label={text.type(`\u2068${title}\u2069`)}
                  hideLabel
                  disabled={!mayEdit}
                  options={eventTypes.map((value) => ({ value, label: types[value] }))}
                  value={type}
                  onChange={(type) =>
                    setTypes([...without(title), { name: title, type: type as EventType }])
                  }
                />
              </div>
              {mayEdit && !learned.has(title) && (
                <IconButton
                  icon={XIcon}
                  label={text.removeName(`\u2068${title}\u2069`)}
                  onClick={() => setTypes(without(title))}
                />
              )}
            </li>
          ))}
        </ul>
        {!isAll && fields.length > some && (
          <Button type="button" kind="quiet" size="small" onClick={() => setAll(true)}>
            {text.showAll(number(fields.length))}
          </Button>
        )}
        {mayEdit && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" kind="second" size="small" onClick={() => setAsked('paste')}>
              {text.paste}
            </Button>
            <Button
              type="button"
              kind="second"
              size="small"
              icon={PlusIcon}
              onClick={() => setAsked('name')}
            >
              {text.addName}
            </Button>
          </div>
        )}
      </section>
      {asked === 'paste' && <PasteExample onClose={() => setAsked(undefined)} />}
      {asked === 'name' && (
        <AddName
          onClose={() => setAsked(undefined)}
          onAdd={(name, type) => setTypes([...without(name), { name, type }])}
        />
      )}
    </>
  );
}

/** The data in it, also when it is a whole request. */
function readJson(json: string): object | undefined {
  try {
    const read: unknown = JSON.parse(json);
    if (!read || typeof read !== 'object' || Array.isArray(read)) {
      return;
    }
    const { contact, data } = read as { contact?: unknown; data?: unknown };
    return contact && data && typeof data === 'object' && !Array.isArray(data) ? data : read;
  } catch {
    // It is no JSON.
  }
}

function PasteExample({ onClose }: { onClose: () => void }) {
  const text = useWords(eventWords);
  const own = useWords(words);
  const { id, refresh } = useCampaign();
  const { busy, run, problem } = useTask();
  const [json, setJson] = useState('');
  const [isWrong, setWrong] = useState(false);
  async function save() {
    const data = readJson(json);
    setWrong(!data);
    if (!data) {
      return;
    }
    await run(async () => {
      await api(`/campaigns/${id}/event`, { json: { data } });
      await refresh();
      toast({ title: text.isRead });
      onClose();
    });
  }
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={save}
      title={text.paste}
      intro={text.pasteText}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.read}</Button>
        </>
      }
    >
      <Stack>
        {problem && <Notice tone="bad">{problem}</Notice>}
        <TextArea
          label={text.json}
          hint={text.jsonHint}
          error={isWrong ? text.notJson : undefined}
          dir="ltr"
          rows={10}
          spellCheck={false}
          className="font-mono text-small"
          value={json}
          onChange={({ target }) => {
            setJson(target.value);
            setWrong(false);
          }}
        />
      </Stack>
    </Dialog>
  );
}

function AddName({
  onClose,
  onAdd,
}: {
  onClose: () => void;
  onAdd: (name: string, type: EventType) => void;
}) {
  const text = useWords(eventWords);
  const own = useWords(words);
  const { types } = useWords(fieldWords);
  const [name, setName] = useState('');
  const [type, setType] = useState<EventType>('text');
  const [isWrong, setWrong] = useState(false);
  function save() {
    const wanted = name.trim();
    if (!/^[\w.-]{1,150}$/.test(wanted)) {
      return setWrong(true);
    }
    onAdd(wanted, type);
    onClose();
  }
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={save}
      title={text.addName}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button>{text.add}</Button>
        </>
      }
    >
      <Stack>
        <Field
          label={text.newName}
          hint={text.newNameHint}
          error={isWrong ? text.badName : undefined}
          dir="ltr"
          autoComplete="off"
          value={name}
          onChange={({ target }) => {
            setName(target.value);
            setWrong(false);
          }}
        />
        <SelectField
          label={text.kind}
          options={eventTypes.map((value) => ({ value, label: types[value] }))}
          value={type}
          onChange={(type) => setType(type as EventType)}
        />
      </Stack>
    </Dialog>
  );
}
