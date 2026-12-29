import {
  ArrowDownIcon,
  ArrowUpIcon,
  DotsThreeIcon,
  PlusIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import {
  Button,
  ChoiceField,
  Columns,
  cx,
  Field,
  FormErrors,
  IconButton,
  Menu,
  NumberField,
  SelectField,
  Switch,
  TextArea,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import type { FieldGroup } from '../../../server/src/contact-field-groups.ts';
import { FieldName, FieldType, suggestName, type Option } from '../../../server/src/field-types.ts';
import { FormScreen, useKeepTyped } from '../form-screen.tsx';
import { useFieldTypes } from '../plugin-parts.tsx';
import { sure } from '../sure.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { useGroupTitle } from './groups.ts';
import type { ContactField } from './use-fields.ts';
import { fieldWords } from './words.ts';

/** An option while someone works on it. `was` is the value that is saved now. */
interface Row extends Option {
  key: number;
  was?: string;
  /** Someone just added it, so they go on typing there. */
  isNew?: boolean;
  /** The value still follows the label. */
  follows?: boolean;
}

let lastKey = 0;
const newRow = (): Row => ({ key: ++lastKey, label: '', value: '', follows: true });

const longList = 'max-h-80 overflow-y-auto rounded-control border border-line p-2';

const numberOf = (text: string) => (text.trim() ? Number(text) : null);

/** For a new field, or to change one. The name and the type of a saved field stay as they are. */
export function FieldForm({
  field,
  groups,
  title,
  onClose,
  onSaved,
}: {
  field?: ContactField;
  groups: FieldGroup[];
  /** What a new field starts with. */
  title?: string;
  onClose: () => void;
  onSaved: (name: string) => void;
}) {
  const text = useWords(fieldWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const [first] = useState(() => ({
    title: field?.title ?? title?.slice(0, 100) ?? '',
    /** Empty as long as it follows the title. */
    name: field?.name ?? '',
    type: field?.type ?? ('text' as FieldType),
    pluginType: field?.pluginType ?? '',
    description: field?.description ?? '',
    groupId: field?.groupId ?? sure(groups[0]).id,
    least: String(field?.least ?? ''),
    most: String(field?.most ?? ''),
    maxLength: String(field?.maxLength ?? ''),
    required: field?.required ?? false,
    isUnique: field?.isUnique ?? false,
    searchable: field?.searchable ?? false,
    sensitive: field?.sensitive ?? false,
    rows: (field?.options.map((option) => ({ ...option, key: ++lastKey, was: option.value })) ?? [
      newRow(),
    ]) as Row[],
  }));
  const [values, setValues] = useState(first);
  const [replace, setReplace] = useState<Record<string, string>>({});
  const [wrong, setWrong] = useState<{ round: number; errors: Record<string, string> }>();
  const { busy, run, error, problem, clear } = useTask();
  const ofPlugins = useFieldTypes();
  const typed = useKeepTyped(JSON.stringify(values) !== JSON.stringify(first));
  const close = () => typed.close(onClose);
  const change = (some: Partial<typeof values>) => setValues((before) => ({ ...before, ...some }));

  const { type, pluginType, rows } = values;
  const name = values.name || (values.title.trim() ? suggestName(values.title) : '');
  const hasOptions = type === 'choice' || type === 'choices';
  const isText = type === 'text' || type === 'long-text';
  const gone = (field?.options ?? []).filter(({ value }) => !rows.some(({ was }) => was === value));
  const kept = rows.filter(({ label, value }) => label.trim() || value.trim());
  // A new value for an option goes along to the contacts that have it.
  const renamed = rows.filter(({ was, value }) => was !== undefined && was !== value.trim());

  /** What is wrong with what someone filled in, by the name of the field. */
  function check() {
    const errors: Record<string, string> = {};
    if (!values.title.trim()) {
      errors.title = text.noTitle;
    }
    if (values.title.trim() && !FieldName.safeParse(name).success) {
      errors.name = text.badName;
    }
    if (type === 'number' && values.least && values.most && +values.least > +values.most) {
      errors.least = text.badRange;
    }
    if (hasOptions) {
      const all = kept.map(({ value }) => value.trim());
      if (!all.length || kept.some(({ label, value }) => !label.trim() || !value.trim())) {
        errors.options = text.noOptions;
      } else if (new Set(all).size < all.length) {
        errors.options = text.sameValue;
      }
    }
    return errors;
  }

  /**
   * Saves a new field or the changes. Options that are gone can get another value for the contacts.
   */
  async function save() {
    clear();
    const errors = check();
    if (Object.keys(errors).length) {
      return setWrong((before) => ({ round: (before?.round ?? 0) + 1, errors }));
    }
    setWrong(undefined);
    const { title, description, groupId, required, isUnique, searchable, sensitive } = values;
    const json = {
      // Without a change it stays in the language that it has.
      ...((!field || title !== first.title) && { title }),
      ...{ description, groupId, required, isUnique, sensitive },
      searchable: searchable && !sensitive,
      ...(type === 'number' && { least: numberOf(values.least), most: numberOf(values.most) }),
      ...(isText && { maxLength: numberOf(values.maxLength) }),
      ...(hasOptions &&
        JSON.stringify(rows) !== JSON.stringify(first.rows) && {
          options: kept.map(({ label, value }) => ({ label: label.trim(), value: value.trim() })),
        }),
    };
    const work = () =>
      field
        ? api(`/contact-fields/${field.id}`, {
            method: 'PATCH',
            json: {
              ...json,
              ...(hasOptions && {
                replace: Object.fromEntries([
                  ...gone.map(({ value }) => [value, replace[value] || null]),
                  ...renamed.map(({ was, value }) => [was, value.trim()]),
                ]),
              }),
            },
          })
        : api('/contact-fields', {
            json: { ...json, name, type, ...(pluginType && { pluginType }) },
          });
    if (!(await run(work))) {
      return;
    }
    typed.saved();
    onSaved(name);
    toast({ title: own.saved });
  }

  const errorOf = (name: string) => wrong?.errors[name];
  const taken = error?.code === 'field-name-taken';
  const errors = Object.entries(wrong?.errors ?? {}).map(([field, text]) => ({ field, text }));
  if (problem) {
    errors.push({ field: taken ? 'name' : 'title', text: problem });
  }
  const input = (key: 'title' | 'description' | 'least' | 'most' | 'maxLength') => ({
    ...{ name: key, value: values[key], error: errorOf(key), autoComplete: 'off' },
    onChange: ({ target }: { target: { value: string } }) => change({ [key]: target.value }),
  });
  const changeRow = (key: number, some: Partial<Row>) =>
    change({ rows: rows.map((row) => (row.key === key ? { ...row, ...some } : row)) });

  function moveRow(index: number, step: -1 | 1) {
    const next = [...rows];
    next.splice(index + step, 0, ...next.splice(index, 1));
    change({ rows: next });
  }

  return (
    <FormScreen
      question={typed.question}
      onClose={close}
      onSubmit={save}
      title={field ? text.editField(`\u2068${field.title}\u2069`) : text.newField}
      actions={
        <>
          <Button type="button" kind="second" onClick={close}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{field ? own.save : text.addField}</Button>
        </>
      }
    >
      <FormErrors key={`${wrong?.round} ${problem}`} errors={errors} />
      <Field
        {...input('title')}
        label={text.fieldTitle}
        hint={text.fieldTitleHint}
        height={44}
        maxLength={100}
        autoFocus
      />
      <Field
        name="name"
        label={text.name}
        hint={text.nameHint}
        error={errorOf('name') ?? (taken ? problem : undefined)}
        height={44}
        dir="ltr"
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        maxLength={60}
        value={name}
        disabled={Boolean(field)}
        onChange={({ target }) => change({ name: target.value })}
      />
      <SelectField
        label={text.type}
        hint={text.typeHint}
        height={44}
        // Without the plugin, it is a field of the type that it builds on.
        value={ofPlugins.some(({ id }) => id === pluginType) ? pluginType : type}
        disabled={Boolean(field)}
        options={[
          ...FieldType.options.map((type) => ({ value: type, label: text.types[type] })),
          ...ofPlugins.map(({ id, title, pluginName }) => ({
            value: id,
            label: text.typeFrom(title, pluginName),
          })),
        ]}
        onChange={(chosen) => {
          const own = ofPlugins.find(({ id }) => id === chosen);
          change(
            own
              ? { type: own.base, pluginType: own.id }
              : { type: chosen as FieldType, pluginType: '' },
          );
        }}
      />
      {hasOptions && (
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="mb-1 text-[13.5px] font-semibold">{text.options}</legend>
          <p className="text-small text-text-muted">{text.optionsHint}</p>
          {/* A long list, such as all countries, does not push the rest of the form away. */}
          <div className={cx('flex flex-col gap-2', rows.length > 8 && longList)}>
            {rows.map((row, index) => {
              const place = number(index + 1);
              return (
                <div key={row.key} className="flex items-start gap-2">
                  <div className="grid min-w-0 grow grid-cols-2 gap-2">
                    <Field
                      hideLabel
                      name={index ? undefined : 'options'}
                      autoFocus={row.isNew}
                      label={text.labelOf(place)}
                      placeholder={text.label}
                      autoComplete="off"
                      maxLength={200}
                      value={row.label}
                      onChange={({ target: { value: label } }) =>
                        changeRow(row.key, { label, ...(row.follows && { value: label.trim() }) })
                      }
                    />
                    <Field
                      hideLabel
                      label={text.valueOf(place)}
                      placeholder={text.value}
                      autoComplete="off"
                      maxLength={200}
                      value={row.value}
                      onChange={({ target }) =>
                        changeRow(row.key, { value: target.value, follows: false })
                      }
                    />
                  </div>
                  <Menu
                    align="end"
                    items={[
                      {
                        ...{ label: text.moveUp, icon: ArrowUpIcon, disabled: !index },
                        onSelect: () => moveRow(index, -1),
                      },
                      {
                        ...{ label: text.moveDown, icon: ArrowDownIcon },
                        disabled: index === rows.length - 1,
                        onSelect: () => moveRow(index, 1),
                      },
                      {
                        ...{ label: text.remove, icon: TrashIcon, disabled: rows.length === 1 },
                        onSelect: () => change({ rows: rows.filter(({ key }) => key !== row.key) }),
                      },
                    ]}
                    trigger={(open) => (
                      <IconButton
                        {...open}
                        type="button"
                        icon={DotsThreeIcon}
                        label={own.moreFor(row.label || place)}
                      />
                    )}
                  />
                </div>
              );
            })}
          </div>
          {errorOf('options') && <p className="text-small text-danger">{errorOf('options')}</p>}
          {renamed.length > 0 && <p role="status">{text.valueWarning}</p>}
          <Button
            type="button"
            kind="second"
            icon={PlusIcon}
            className="self-start"
            onClick={() => change({ rows: [...rows, { ...newRow(), isNew: true }] })}
          >
            {text.addOption}
          </Button>
          {gone.map(({ label, value }) => (
            <SelectField
              key={value}
              label={text.replaceWith(label)}
              value={replace[value] ?? ''}
              options={[
                { value: '', label: text.replaceEmpty },
                ...kept
                  .filter(({ label, value }) => label.trim() && value.trim())
                  .map((row) => ({ value: row.value.trim(), label: row.label })),
              ]}
              onChange={(next) => setReplace({ ...replace, [value]: next })}
            />
          ))}
        </fieldset>
      )}
      {type === 'number' && (
        <Columns min={160} className="gap-5!">
          <NumberField {...input('least')} label={text.least} step="any" />
          <NumberField {...input('most')} label={text.most} step="any" />
        </Columns>
      )}
      {isText && (
        <NumberField {...input('maxLength')} label={text.maxLength} min={1} max={10_000} />
      )}
      <TextArea
        {...input('description')}
        label={text.description}
        hint={text.descriptionHint}
        rows={2}
        maxLength={500}
      />
      {groups.length > 1 && (
        <GroupChoice
          groups={groups}
          value={values.groupId}
          onChange={(groupId) => change({ groupId })}
        />
      )}
      <div className="flex flex-col">
        <Switch
          label={text.required}
          hint={text.requiredHint}
          on={values.required}
          onChange={(required) => change({ required })}
        />
        <Switch
          label={text.unique}
          hint={text.uniqueHint}
          on={values.isUnique}
          // Someone who looks for a customer number expects to find it.
          onChange={(isUnique) => change({ isUnique, ...(isUnique && { searchable: true }) })}
        />
        <Switch
          label={text.sensitive}
          hint={text.sensitiveHint}
          on={values.sensitive}
          onChange={(sensitive) => change({ sensitive })}
        />
        <Switch
          label={text.searchable}
          hint={text.searchableHint}
          on={values.searchable && !values.sensitive}
          disabled={values.sensitive}
          onChange={(searchable) => change({ searchable })}
        />
      </div>
    </FormScreen>
  );
}

/** In which group a field is. */
export function GroupChoice({
  groups,
  ...field
}: {
  groups: FieldGroup[];
  value: string;
  onChange: (id: string) => void;
}) {
  const text = useWords(fieldWords);
  const title = useGroupTitle();
  const options = groups.map((group) => ({ value: group.id, label: title(group) }));
  const Choice = options.length > 7 ? ChoiceField : SelectField;
  return <Choice {...field} label={text.group} hint={text.groupHint} options={options} />;
}
