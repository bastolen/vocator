import { PlusIcon, XIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';

import { api, useUser, type Contact } from '@vocator/plugin-kit/screen';
import {
  Button,
  Checkbox,
  ChoiceField,
  FormErrors,
  IconButton,
  Loading,
  Radios,
  RuleGroup,
  SelectField,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { fuzzyOf, mostAlike, mostFields, type RuleField } from '../../../server/src/match-kinds.ts';
import { useNameOf } from '../contacts/use-contacts.ts';
import { FormScreen, useKeepTyped } from '../form-screen.tsx';
import { useComparisons } from '../plugin-parts.tsx';
import { sure } from '../sure.ts';
import { useExplain, useTask } from '../use-task.ts';
import { words } from '../words.ts';
import type { Comparable, DuplicateRule } from './use-duplicates.ts';
import { duplicateWords } from './words.ts';

/** A field while someone works on the rule. Without a name, nothing is chosen yet. */
type Row = RuleField & { key: number };

let lastKey = 0;
const newRow = (): Row => ({ key: ++lastKey, name: '', match: 'exact', emptyIsSame: false });

/** For a new rule, or to change one. */
export function RuleForm({
  rule,
  fields,
  onClose,
  onSaved,
}: {
  rule?: DuplicateRule;
  fields: Comparable[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const text = useWords(duplicateWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const { may } = useUser();
  const [first] = useState(() => ({
    rows: rule?.fields.map((field) => ({ ...field, key: ++lastKey })) ?? [newRow()],
    action: rule?.action ?? ('show' as const),
  }));
  const [rows, setRows] = useState<Row[]>(first.rows);
  const [action, setAction] = useState<DuplicateRule['action']>(first.action);
  const [wrong, setWrong] = useState<{ round: number; errors: Record<string, string> }>();
  const { busy, run, problem, clear } = useTask();
  const typed = useKeepTyped(JSON.stringify({ rows, action }) !== JSON.stringify(first));
  const close = () => typed.close(onClose);
  const change = (key: number, some: Partial<Row>) =>
    setRows((rows) => rows.map((row) => (row.key === key ? { ...row, ...some } : row)));

  const open = fields.filter(({ sensitive }) => !sensitive || may('contacts.sensitive'));
  const isFuzzy = rows.some(({ match }) => match !== 'exact');
  const isAllEmpty = rows.every(({ emptyIsSame }) => emptyIsSame);
  const chosen = rows.filter(({ name }) => name);
  const json = {
    fields: chosen.map(({ name, match, emptyIsSame }) => ({ name, match, emptyIsSame })),
    // Two different people can look alike.
    action: isFuzzy ? 'show' : action,
  };

  async function save() {
    clear();
    const errors: Record<string, string> = Object.fromEntries(
      rows.filter(({ name }) => !name).map(({ key }) => [`field-${key}`, text.noField]),
    );
    if (!Object.keys(errors).length && isAllEmpty) {
      errors[`empty-${sure(rows[0]).key}`] = text.allEmpty;
    }
    if (Object.keys(errors).length) {
      return setWrong((before) => ({ round: (before?.round ?? 0) + 1, errors }));
    }
    setWrong(undefined);
    const work = () =>
      rule
        ? api(`/duplicates/rules/${rule.id}`, { method: 'PATCH', json })
        : api('/duplicates/rules', { json });
    if (!(await run(work))) {
      return;
    }
    typed.saved();
    onSaved();
    toast({ title: own.saved });
  }

  // Once someone chose the field, there is nothing wrong with it any more.
  const errors = Object.entries(wrong?.errors ?? {})
    .filter(([field]) => !chosen.some(({ key }) => field === `field-${key}`))
    .map(([field, text]) => ({ field, text }));
  if (problem) {
    errors.push({ field: `field-${sure(rows[0]).key}`, text: problem });
  }
  return (
    <FormScreen
      question={typed.question}
      onClose={close}
      onSubmit={save}
      title={rule ? text.editRule : text.newRule}
      actions={
        <>
          <Button type="button" kind="second" onClick={close}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{rule ? own.save : text.addRule}</Button>
        </>
      }
    >
      <FormErrors key={`${wrong?.round} ${problem}`} errors={errors} />
      <fieldset className="flex min-w-0 flex-col">
        <legend className="mb-2 text-[13.5px] font-semibold">{text.fields}</legend>
        {rows.map((row, index) => (
          <div key={row.key}>
            {index > 0 && <p className="py-1.5 ps-4 font-medium text-text-muted">{text.and}</p>}
            <FieldRow
              row={row}
              place={number(index + 1)}
              // A field can be in a rule once.
              fields={open.filter(({ name }) => !rows.some((o) => o !== row && o.name === name))}
              all={fields}
              error={row.name ? undefined : wrong?.errors[`field-${row.key}`]}
              onChange={(some) => change(row.key, some)}
              onRemove={
                rows.length > 1
                  ? () => setRows((rows) => rows.filter(({ key }) => key !== row.key))
                  : undefined
              }
            />
          </div>
        ))}
        {rows.length < Math.min(mostFields, open.length) && (
          <Button
            type="button"
            kind="second"
            icon={PlusIcon}
            className="mt-3 self-start"
            onClick={() => setRows((rows) => [...rows, newRow()])}
          >
            {text.addField}
          </Button>
        )}
      </fieldset>
      {isFuzzy ? (
        <p className="text-text-muted">{text.onlyShow}</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          <Radios
            label={text.action}
            value={action}
            onChange={setAction}
            options={[
              { value: 'show', label: text.show, detail: text.showDetail },
              { value: 'update', label: text.update, detail: text.updateDetail },
            ]}
          />
          <p className="text-small text-text-muted">{text.byHand}</p>
        </div>
      )}
      <Preview rule={chosen.length === rows.length && !isAllEmpty ? json : undefined} />
    </FormScreen>
  );
}

/** One field of a rule for duplicates, with how to compare it. */
function FieldRow({
  row,
  place,
  fields,
  all,
  error,
  onChange,
  onRemove,
}: {
  row: Row;
  place: string;
  /** What someone can choose here. */
  fields: Comparable[];
  all: Comparable[];
  error?: string;
  onChange: (some: Partial<Row>) => void;
  /** Not for the only one. */
  onRemove?: () => void;
}) {
  const text = useWords(duplicateWords);
  const comparisons = useComparisons();
  const field = all.find(({ name }) => name === row.name);
  const title = field?.title ?? (row.name || text.field(place));
  const isIsolated = `\u2068${title}\u2069`;
  const fuzzy = field && fuzzyOf(field.type);
  const ways = [
    { value: 'exact', label: text.exact, detail: text.exactDetail },
    ...(fuzzy ? [{ value: fuzzy, label: text.fuzzy, detail: text.fuzzyDetail[fuzzy] }] : []),
    ...comparisons
      .filter(({ types }) => field && !field.sensitive && types.includes(field.type))
      .map(({ id, title, pluginName }) => ({
        ...{ value: id, label: text.fromPlugin(title, pluginName) },
      })),
  ];
  // The plugin of the saved way does not run now.
  if (field && !ways.some(({ value }) => value === row.match)) {
    ways.push({ value: row.match, label: row.match });
  }
  const choices = fields.map(({ name, title }) => ({ value: name, label: title }));
  // One that this person may not choose, but that is in the rule already.
  if (row.name && !choices.some(({ value }) => value === row.name)) {
    choices.push({ value: row.name, label: title });
  }
  const Ways = ways.length > 7 ? ChoiceField : SelectField;
  return (
    <RuleGroup label={isIsolated}>
      <div className="flex items-start gap-2 py-1.5">
        <div className="grid min-w-0 grow gap-2 sm:grid-cols-2">
          <ChoiceField
            hideLabel
            name={`field-${row.key}`}
            label={text.field(place)}
            placeholder={text.chooseField}
            error={error}
            value={row.name}
            options={choices}
            onChange={(name) => onChange({ name, match: 'exact' })}
          />
          {ways.length > 1 ? (
            <Ways
              hideLabel
              label={text.match(isIsolated)}
              value={row.match}
              options={ways}
              onChange={(match) => onChange({ match })}
            />
          ) : (
            field && <p className="self-center px-3 text-text-muted">{text.exact}</p>
          )}
        </div>
        {onRemove && (
          <IconButton
            type="button"
            icon={XIcon}
            label={text.remove(isIsolated)}
            onClick={onRemove}
          />
        )}
      </div>
      <Checkbox
        name={`empty-${row.key}`}
        label={text.emptyIsSame}
        checked={row.emptyIsSame}
        onChange={({ target }) => onChange({ emptyIsSame: target.checked })}
      />
    </RuleGroup>
  );
}

interface Tried {
  matches: number;
  /** Their value says nothing, because too many contacts have it. */
  leftOut: number;
  tried: number;
  total: number;
  examples: [Contact, Contact][];
}

/** What the rule would find now, before someone saves it. */
function Preview({ rule }: { rule?: object }) {
  const text = useWords(duplicateWords);
  const { number } = useLanguage();
  const nameOf = useNameOf();
  const explain = useExplain();
  const wanted = rule && JSON.stringify(rule);
  const [answer, setAnswer] = useState<{ of?: string; data?: Tried; failed?: unknown }>({});
  useEffect(() => {
    if (!wanted) {
      return;
    }
    const stop = new AbortController();
    // Not for every step on the way to the rule that someone wants.
    const timer = setTimeout(() => {
      api<Tried>('/duplicates/rules/try', { json: JSON.parse(wanted), signal: stop.signal }).then(
        (data) => !stop.signal.aborted && setAnswer({ of: wanted, data }),
        (failed) => !stop.signal.aborted && setAnswer({ of: wanted, failed }),
      );
    }, 400);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [wanted]);
  const isCurrent = wanted !== undefined && answer.of === wanted;
  const { data, failed } = answer;
  return (
    <section className="rounded-card bg-surface-tint px-4 py-3.5">
      <h3 className="font-semibold">{text.preview}</h3>
      <div role="status">
        {!wanted ? (
          <p className="text-text-muted">{text.previewLater}</p>
        ) : !isCurrent ? (
          <Loading kind="text" />
        ) : failed || !data ? (
          <p>{explain(failed)}</p>
        ) : (
          <>
            <p>{text.matches(data.matches, number(data.matches))}</p>
            {data.leftOut > 0 && (
              <p className="text-text-muted">
                {text.leftOut(data.leftOut, number(data.leftOut), number(mostAlike))}
              </p>
            )}
            {data.tried < data.total && (
              <p className="text-text-muted">{text.tried(number(data.tried))}</p>
            )}
            {data.examples.length > 0 && (
              <ul aria-label={text.examples} className="mt-2.5 flex flex-col gap-2">
                {data.examples.map((pair) => (
                  <li key={pair.map(({ id }) => id).join()} className="grid gap-x-4 sm:grid-cols-2">
                    {pair.map((contact) => (
                      <span key={contact.id} className="min-w-0 wrap-anywhere">
                        <bdi className="font-medium">{nameOf(contact)}</bdi>
                        <bdi className="block text-small text-text-muted">{contact.email}</bdi>
                      </span>
                    ))}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}
