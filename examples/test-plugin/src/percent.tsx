import type { FieldInputProps, FieldTypes } from '@vocator/plugin-kit/screen';
import { Field, useLanguage } from '@vocator/ui-kit';

function Percent({ value }: { value: number }) {
  const { locale } = useLanguage();
  return new Intl.NumberFormat(locale, { style: 'percent' }).format(value / 100);
}

function PercentField({ value, onChange, ...field }: FieldInputProps<number>) {
  return (
    <Field
      {...field}
      type="number"
      min={0}
      max={100}
      after="%"
      value={value ?? ''}
      onChange={({ target }) => onChange(target.value === '' ? null : Number(target.value))}
    />
  );
}

export const fieldTypes: FieldTypes = { percent: { Value: Percent, Input: PercentField } };
