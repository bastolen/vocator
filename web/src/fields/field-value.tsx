import {
  ChoiceField,
  ChoicesField,
  DateField,
  Field,
  Loading,
  NumberField,
  TextArea,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { FieldValue } from '../../../server/src/field-types.ts';
import { ErrorBoundary } from '../error-boundary.tsx';
import { useFieldType } from '../plugin-parts.tsx';
import type { ContactField } from './use-fields.ts';
import { fieldWords } from './words.ts';

interface Shown {
  field: ContactField;
  value?: FieldValue;
}

/** A sensitive value never goes to a plugin, so that looks like the base of the type. */
const typeOf = ({ pluginType, sensitive }: ContactField) => (sensitive ? null : pluginType);

/** The value of a field as people read it. */
export function ShownValue({ field, value }: Shown) {
  const { code } = useFieldType(typeOf(field));
  const plain = <PlainValue field={field} value={value} />;
  if (value === undefined || !code?.Value) {
    return plain;
  }
  return (
    <ErrorBoundary instead={plain} retryOn={value}>
      <code.Value value={value} />
    </ErrorBoundary>
  );
}

/** A value of a field to read, written for the language of the reader. */
function PlainValue({ field, value }: Shown) {
  const text = useWords(fieldWords);
  const { date, number, locale } = useLanguage();
  if (value === undefined) {
    return null;
  }
  const labelOf = (value: string) =>
    field.options.find((option) => option.value === value)?.label ?? value;
  if (typeof value === 'boolean') {
    return value ? text.yes : text.no;
  }
  if (typeof value === 'number') {
    return number(value, { maximumFractionDigits: 20 });
  }
  if (Array.isArray(value)) {
    return <bdi>{new Intl.ListFormat(locale, { type: 'unit' }).format(value.map(labelOf))}</bdi>;
  }
  switch (field.type) {
    case 'choice':
      return <bdi>{labelOf(value)}</bdi>;
    // A day is the same everywhere, so it does not move with the time zone.
    case 'date':
      return date(`${value}T12:00:00`, { dateStyle: 'long' });
    case 'date-time':
      return date(value, { dateStyle: 'long', timeStyle: 'short' });
    case 'url':
      return (
        <a href={value} target="_blank" rel="noreferrer" dir="ltr" className="wrap-anywhere">
          {value}
        </a>
      );
    case 'email':
    case 'phone':
      return (
        <bdi dir="ltr" className="wrap-anywhere">
          {value}
        </bdi>
      );
    default:
      return <bdi className="wrap-anywhere whitespace-pre-line">{value}</bdi>;
  }
}

/** A moment as the browser wants it in a field, in the time zone of whoever looks. */
function toLocal(moment: string) {
  const time = new Date(moment);
  if (Number.isNaN(time.getTime())) {
    return '';
  }
  return new Date(time.getTime() - time.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

interface Input {
  field: ContactField;
  value: FieldValue | null;
  error?: string;
  onChange: (value: FieldValue | null) => void;
}

/** The right input for the type of a field. Nothing in it is `null`. */
export function ValueField(props: Input) {
  const { field, value, error, onChange } = props;
  const { loading, code } = useFieldType(typeOf(field));
  const plain = <PlainField {...props} />;
  if (loading) {
    return <Loading />;
  }
  if (!code?.Input) {
    return plain;
  }
  return (
    // What someone filled in stays, also when the code of the plugin crashes.
    <ErrorBoundary instead={plain}>
      <code.Input
        name={`field:${field.name}`}
        label={field.title}
        hint={field.description || undefined}
        {...{ error, value, onChange, required: field.required }}
      />
    </ErrorBoundary>
  );
}

/** The input for the type of a field. */
function PlainField({ field, value, error, onChange }: Input) {
  const text = useWords(fieldWords);
  const { type, title: label, description, name, required } = field;
  const shared = { label, hint: description || undefined, error, height: 44 as const };
  const typed = {
    ...shared,
    ...{ name: `field:${name}`, 'aria-required': required },
    ...{ value: String(value ?? ''), autoComplete: 'off' },
    onChange: ({ target }: { target: { value: string } }) => onChange(target.value || null),
  };
  switch (type) {
    case 'long-text':
      return <TextArea {...typed} rows={4} maxLength={field.maxLength ?? 10_000} />;
    case 'number':
      return (
        <NumberField
          {...typed}
          step="any"
          min={field.least ?? undefined}
          max={field.most ?? undefined}
        />
      );
    case 'date':
      return (
        <DateField
          {...shared}
          anyYear
          canClear
          value={String(value ?? '')}
          onChange={(day) => onChange(day || null)}
        />
      );
    case 'date-time':
      return (
        <Field
          {...typed}
          type="datetime-local"
          value={toLocal(String(value ?? ''))}
          onChange={({ target }) =>
            onChange(target.value ? new Date(target.value).toISOString() : null)
          }
        />
      );
    case 'yes-no':
      return (
        <ChoiceField
          {...shared}
          value={value === null ? '' : value ? 'yes' : 'no'}
          options={[
            { value: '', label: text.notSet },
            { value: 'yes', label: text.yes },
            { value: 'no', label: text.no },
          ]}
          onChange={(chosen) => onChange(chosen ? chosen === 'yes' : null)}
        />
      );
    case 'choice':
      return (
        <ChoiceField
          {...shared}
          value={String(value ?? '')}
          options={[{ value: '', label: text.notSet }, ...field.options]}
          onChange={(chosen) => onChange(chosen || null)}
        />
      );
    case 'choices':
      return (
        <ChoicesField
          {...shared}
          values={Array.isArray(value) ? value : []}
          options={field.options}
          onChange={(chosen) => onChange(chosen.length ? chosen : null)}
        />
      );
    case 'email':
      return <Field {...typed} dir="ltr" inputMode="email" autoCapitalize="off" maxLength={254} />;
    case 'phone':
      return <Field {...typed} type="tel" maxLength={50} />;
    case 'url':
      return <Field {...typed} dir="ltr" type="url" placeholder="https://" maxLength={2000} />;
    default:
      return <Field {...typed} maxLength={field.maxLength ?? 500} />;
  }
}
