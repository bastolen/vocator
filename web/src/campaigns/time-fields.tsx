import type { CampaignStepScreenTools } from '@vocator/plugin-kit/screen';
import {
  Checkbox,
  DateField,
  FieldFrame,
  NumberField,
  SelectField,
  Switch,
  TimeField,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import {
  campaignLimits,
  isDate,
  isLong,
  units,
  type Only,
  type Unit,
  type WaitSettings,
  type When,
} from '../../../server/src/campaign-content.ts';
import { useCampaign } from './context.ts';
import { eventWords } from './event-words.ts';
import { weekday } from './timing.ts';
import { campaignWords } from './words.ts';

const morning = '09:00';
const office: Only = { days: [1, 2, 3, 4, 5], from: morning, to: '17:00' };

/** Empty is 0, and a number is never more than the server takes. */
const toAmount = (typed: string) =>
  Math.min(campaignLimits.amount, Math.max(0, Math.trunc(Number(typed)) || 0));

const pick = <T extends string>(options: Record<T, string>) =>
  (Object.entries(options) as [T, string][]).map(([value, label]) => ({ value, label }));

/** Whether it is about days or hours, so that a time zone matters. */
const hasClock = (time: When | WaitSettings) => Boolean(time.only || ('time' in time && time.time));

function OwnZone({ on, onChange }: { on?: true; onChange: (on?: true) => void }) {
  const text = useWords(campaignWords);
  return (
    <Switch
      label={text.ownZone}
      hint={text.ownZoneHint}
      on={Boolean(on)}
      onChange={(on) => onChange(on || undefined)}
    />
  );
}

/** When a step happens, counted from the one before it. */
export function WhenFields({
  when = { type: 'now' },
  onChange,
}: {
  when?: When;
  /** Nothing is right away. */
  onChange: (when?: When) => void;
}) {
  const text = useWords(campaignWords);
  const { only } = when;
  const change = (next: When) => onChange(next.type === 'now' && !next.only ? undefined : next);
  return (
    <>
      <SelectField
        label={text.when}
        options={pick(text.whens)}
        value={when.type}
        onChange={(type) => {
          const same = only && { only };
          if (type === 'after') {
            change({ type, amount: 1, unit: 'days', ...same });
          } else if (type === 'at') {
            change({ type, date: '', time: morning, ...same });
          } else {
            change({ type: 'now', ...same });
          }
        }}
      />
      {when.type === 'after' && (
        <PeriodFields value={when} onChange={(part) => change({ ...when, ...part })} />
      )}
      {when.type === 'at' && (
        <MomentFields value={when} onChange={(part) => change({ ...when, ...part })} />
      )}
      <OnlyFields only={only} onChange={(only) => change({ ...when, only })} />
      {hasClock(when) && (
        <OwnZone on={when.ownZone} onChange={(ownZone) => change({ ...when, ownZone })} />
      )}
    </>
  );
}

/** The settings of a step that waits. */
export function WaitFields({
  settings,
  onChange,
  tools: { fields },
}: {
  settings: WaitSettings;
  onChange: (change: Partial<WaitSettings>) => void;
  tools: CampaignStepScreenTools;
}) {
  const text = useWords(campaignWords);
  const { only } = settings;
  return (
    <>
      <SelectField
        label={text.waitFor}
        options={pick(text.waits)}
        value={settings.for}
        onChange={(kind) => {
          if (kind === 'period') {
            onChange({ for: kind, amount: 1, unit: 'days' });
          }
          if (kind === 'date') {
            onChange({ for: kind, date: '', time: morning });
          }
          if (kind === 'field') {
            onChange({ for: kind, field: '', days: 1, side: 'before', time: morning });
          }
        }}
      />
      {settings.for === 'period' && <PeriodFields value={settings} onChange={onChange} />}
      {settings.for === 'date' && <MomentFields value={settings} onChange={onChange} />}
      {settings.for === 'field' && (
        <FieldFields value={settings} onChange={onChange} fields={fields} />
      )}
      <OnlyFields only={only} onChange={(only) => onChange({ only })} />
      {hasClock(settings) && (
        <OwnZone on={settings.ownZone} onChange={(ownZone) => onChange({ ownZone })} />
      )}
    </>
  );
}

interface Period {
  amount: number;
  unit: Unit;
  time?: string;
}

/** How long, such as 3 days. */
export function AmountFields({
  value: { amount, unit },
  onChange,
}: {
  value: Pick<Period, 'amount' | 'unit'>;
  onChange: (change: { amount?: number; unit?: Unit }) => void;
}) {
  const text = useWords(campaignWords);
  return (
    <div className="flex gap-3">
      <div className="w-24 shrink-0">
        <NumberField
          label={text.amount}
          min={1}
          max={campaignLimits.amount}
          value={amount || ''}
          onChange={({ target }) => onChange({ amount: toAmount(target.value) })}
        />
      </div>
      <SelectField
        label={text.unit}
        options={units.map((unit) => ({ value: unit, label: text.units[unit] }))}
        value={unit}
        onChange={(unit) => onChange({ unit: unit as Unit })}
      />
    </div>
  );
}

function PeriodFields({
  value: { amount, unit, time },
  onChange,
}: {
  value: Period;
  onChange: (change: Partial<Period>) => void;
}) {
  const text = useWords(campaignWords);
  return (
    <>
      <AmountFields
        value={{ amount, unit }}
        onChange={(part) =>
          onChange({ ...part, ...(part.unit && !isLong(part.unit) && { time: undefined }) })
        }
      />
      {isLong(unit) && (
        <Switch
          label={text.atTime}
          on={time !== undefined}
          onChange={(on) => onChange({ time: on ? morning : undefined })}
        />
      )}
      {time !== undefined && <Clock value={time} onChange={(time) => onChange({ time })} />}
    </>
  );
}

/** A date and a time in the time zone of Vocator. */
export function MomentFields({
  label,
  value: { date, time },
  error,
  onChange,
}: {
  /** Only when there is more than one date. */
  label?: string;
  value: { date: string; time: string };
  error?: string;
  onChange: (change: { date?: string; time?: string }) => void;
}) {
  const text = useWords(campaignWords);
  const { timeZone } = useCampaign();
  const today = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
  return (
    <>
      <DateField
        label={label ?? text.date}
        error={error}
        value={date}
        min={today}
        onChange={(date) => onChange({ date })}
      />
      <Clock value={time} onChange={(time) => onChange({ time })} />
    </>
  );
}

function Clock({ value, onChange }: { value: string; onChange: (time: string) => void }) {
  const text = useWords(campaignWords);
  const { timeZone } = useCampaign();
  return (
    <TimeField
      label={text.time}
      hint={text.inZone(timeZone.replaceAll('_', ' '))}
      value={value}
      onChange={({ target }) => onChange(target.value)}
    />
  );
}

type FieldWait = Extract<WaitSettings, { for: 'field' }>;

function FieldFields({
  value: { field, days, side, time, yearly },
  onChange,
  fields,
}: {
  value: FieldWait;
  onChange: (change: Partial<FieldWait>) => void;
  fields: CampaignStepScreenTools['fields'];
}) {
  const event = useWords(eventWords);
  const text = useWords(campaignWords);
  const dates = fields.filter(isDate);
  if (!dates.length && !field) {
    return <p className="text-text-muted">{text.noDates}</p>;
  }
  return (
    <>
      <SelectField
        label={text.field}
        placeholder={text.chooseField}
        options={dates.map(({ id, title }) => ({
          ...{ value: id, label: title },
          group: id.startsWith('contact:')
            ? text.ofContact
            : id.startsWith('segment:')
              ? text.segment
              : id.startsWith('start:')
                ? text.ofStart
                : id.startsWith('event:')
                  ? event.ofEvent
                  : text.ofEntry,
        }))}
        value={dates.some(({ id }) => id === field) ? field : ''}
        onChange={(field) => onChange({ field })}
      />
      <div className="flex gap-3">
        <div className="w-24 shrink-0">
          <NumberField
            label={text.days}
            min={0}
            max={campaignLimits.amount}
            value={String(days)}
            onChange={({ target }) => onChange({ days: toAmount(target.value) })}
          />
        </div>
        <SelectField
          label={text.side}
          options={pick(text.sides)}
          value={side}
          onChange={(side) => onChange({ side: side as FieldWait['side'] })}
        />
      </div>
      <Clock value={time} onChange={(time) => onChange({ time })} />
      <Switch
        label={text.yearly}
        on={Boolean(yearly)}
        onChange={(on) => onChange({ yearly: on || undefined })}
      />
    </>
  );
}

/** Certain days of the week, and between two hours. */
function OnlyFields({ only, onChange }: { only?: Only; onChange: (only?: Only) => void }) {
  const text = useWords(campaignWords);
  const { locale } = useLanguage();
  return (
    <>
      <Switch
        label={text.only}
        hint={text.onlyHint}
        on={Boolean(only)}
        onChange={(on) => onChange(on ? office : undefined)}
      />
      {only && (
        <>
          <FieldFrame group label={text.weekdays}>
            {() => (
              <div className="grid grid-cols-2 gap-x-3">
                {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                  <Checkbox
                    key={day}
                    label={weekday(locale, day, 'long')}
                    checked={only.days.includes(day)}
                    onChange={({ target }) => {
                      const others = only.days.filter((other) => other !== day);
                      const days = target.checked ? [...others, day].sort() : others;
                      onChange({ ...only, days });
                    }}
                  />
                ))}
              </div>
            )}
          </FieldFrame>
          <div className="flex gap-3">
            <TimeField
              label={text.from}
              value={only.from}
              onChange={({ target }) => onChange({ ...only, from: target.value })}
            />
            <TimeField
              label={text.to}
              value={only.to}
              onChange={({ target }) => onChange({ ...only, to: target.value })}
            />
          </div>
        </>
      )}
    </>
  );
}
