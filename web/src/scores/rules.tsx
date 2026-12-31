import { DotsThreeIcon, PencilSimpleIcon, PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { Fragment, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import {
  Button,
  Dialog,
  Empty,
  Field,
  IconButton,
  Menu,
  Notice,
  Section,
  SelectField,
  Table,
  TextLink,
  useLanguage,
  useWords,
  type Column,
} from '@vocator/ui-kit';

import { isGoodWhere, type Part, type Subject } from '../../../server/src/rules.ts';
import { mostScoreRules, oftens, type Often } from '../../../server/src/score-changes.ts';
import type { AlsoChanged } from '../../../server/src/score-rules.ts';
import { EventDetails } from '../segments/event-rule.tsx';
import { usePhone } from '../use-phone.ts';
import { words } from '../words.ts';
import {
  readPoints,
  showPoints,
  toRow,
  useSayRule,
  useTitleOfKind,
  type RuleRow,
  type ScoreRules,
} from './use-rules.ts';
import { scoreWords } from './words.ts';

let lastKey = 0;

/** The rules of a score. They are saved with the rest of the page. */
export function Rules({
  rows,
  data: { kinds, knowsOpens },
  isWrong,
  onChange,
}: {
  rows: RuleRow[];
  data: ScoreRules;
  isWrong: boolean;
  onChange: (rows: RuleRow[]) => void;
}) {
  const text = useWords(scoreWords);
  const own = useWords(words);
  const phone = usePhone();
  const say = useSayRule(kinds);
  const add = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<RuleRow>();
  const change = (key: string, some: Partial<RuleRow>) =>
    onChange(rows.map((row) => (row.key === key ? { ...row, ...some } : row)));
  const start = () =>
    setOpen({ key: `new ${++lastKey}`, kind: '', details: {}, points: '', often: 'day' });

  const often = (row: RuleRow) => (
    <SelectField
      hideLabel
      label={text.oftenOf(say(row))}
      value={row.often}
      options={oftens.map((value) => ({ value, label: text.oftens[value] }))}
      onChange={(often) => change(row.key, { often: often as Often })}
    />
  );
  const columns: Column<RuleRow>[] = [
    {
      ...{ id: 'when', title: text.when },
      cell: (row) => (
        <div className="flex flex-col gap-1.5 py-2 whitespace-normal">
          <span className="font-medium wrap-anywhere">{say(row)}</span>
          <Closed kinds={kinds} kind={row.kind} />
          {phone && often(row)}
        </div>
      ),
    },
    {
      ...{ id: 'points', title: text.howMany, width: '104px' },
      cell: (row) => (
        <div className="w-20 py-2">
          <Field
            hideLabel
            label={text.pointsOf(say(row))}
            autoComplete="off"
            dir="ltr"
            maxLength={8}
            value={row.points}
            error={isWrong && !readPoints(row.points) ? text.badRulePoints : undefined}
            onChange={({ target }) => change(row.key, { points: target.value })}
            onBlur={() => change(row.key, { points: tidy(row.points) })}
          />
        </div>
      ),
    },
    ...(phone
      ? []
      : [
          {
            ...{ id: 'often', title: text.often, width: '190px' },
            cell: (row: RuleRow) => <div className="py-2">{often(row)}</div>,
          },
        ]),
    {
      ...{ id: 'more', title: text.options, hideTitle: true, width: '56px' },
      cell: (row) => {
        const kind = kinds.find(({ on }) => on === row.kind);
        return (
          <Menu
            align="end"
            items={[
              ...(kind && !kind.closed
                ? [
                    {
                      ...{ label: text.editRule, icon: PencilSimpleIcon },
                      onSelect: () => setOpen(row),
                    },
                  ]
                : []),
              {
                ...{ label: text.removeRule, icon: TrashIcon, danger: true },
                onSelect: () => {
                  onChange(rows.filter(({ key }) => key !== row.key));
                  add.current?.focus();
                },
              },
            ]}
            trigger={(open) => (
              <IconButton
                {...open}
                type="button"
                icon={DotsThreeIcon}
                label={own.moreFor(say(row))}
              />
            )}
          />
        );
      },
    },
  ];

  return (
    <Section title={text.rules} intro={text.rulesText}>
      {rows.length > 0 ? (
        <Table
          label={text.rules}
          columns={columns}
          rows={rows}
          rowId={({ key }) => key}
          rowLabel={say}
        />
      ) : (
        <p className="text-text-muted">{text.noRulesText}</p>
      )}
      {rows.length < mostScoreRules ? (
        <Button
          ref={add}
          type="button"
          kind="second"
          icon={PlusIcon}
          className="self-start"
          onClick={start}
        >
          {text.addRule}
        </Button>
      ) : (
        <p className="text-small text-text-muted">{text.manyRules}</p>
      )}
      {open &&
        createPortal(
          // A form cannot be in a form, and what happens in this one is not for the one behind it.
          <div
            role="presentation"
            className="contents"
            onSubmit={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <EditRule
              rule={open}
              isNew={!rows.some(({ key }) => key === open.key)}
              {...{ kinds, knowsOpens }}
              onClose={() => setOpen(undefined)}
              onDone={(rule) => {
                onChange(
                  rows.some(({ key }) => key === rule.key)
                    ? rows.map((row) => (row.key === rule.key ? rule : row))
                    : [...rows, rule],
                );
                setOpen(undefined);
              }}
            />
          </div>,
          document.body,
        )}
    </Section>
  );
}

const tidy = (typed: string) => {
  const points = readPoints(typed);
  return points ? showPoints(points) : typed;
};

function Closed({ kinds, kind }: { kinds: Subject[]; kind: string }) {
  const text = useWords(scoreWords);
  return (
    kinds.some(({ on, closed }) => on === kind && closed) && (
      <span className="text-small text-text-muted">{text.closedRule}</span>
    )
  );
}

/** The dialog for one rule. It goes in the table, and is saved with the score. */
function EditRule({
  rule: first,
  isNew,
  kinds,
  knowsOpens,
  onClose,
  onDone,
}: {
  rule: RuleRow;
  isNew: boolean;
  kinds: Subject[];
  knowsOpens: boolean;
  onClose: () => void;
  onDone: (rule: RuleRow) => void;
}) {
  const text = useWords(scoreWords);
  const own = useWords(words);
  const titleOf = useTitleOfKind();
  const [rule, setRule] = useState(first);
  const [tried, setTried] = useState(false);
  const { kind, details, points, often } = rule;
  const subject = kinds.find(({ on }) => on === kind);
  const isRight = subject && isGoodWhere(details, subject.details);
  const change = (some: Partial<RuleRow>) => setRule((before) => ({ ...before, ...some }));
  const choose = (key: string, part?: Part) => {
    const { [key]: _, ...others } = details;
    change({ details: part ? { ...others, [key]: part } : others });
  };
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={() =>
        isRight && readPoints(points) ? onDone({ ...rule, points: tidy(points) }) : setTried(true)
      }
      title={isNew ? text.addRule : text.editRule}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button>{text.useRule}</Button>
        </>
      }
    >
      <SelectField
        label={text.when}
        placeholder={text.chooseRule}
        value={kind}
        error={tried && !kind ? text.ruleMissing : undefined}
        options={kinds
          // Without the names of the emails, someone cannot make a rule about them.
          .filter(({ closed }) => !closed)
          .map((one) => ({ value: one.on, label: titleOf(one) }))}
        onChange={(kind) =>
          change({
            ...{ kind, details: {} },
            // Someone who sends a form twice did two things.
            ...(isNew && { often: kind === 'form:sent' ? 'every' : 'day' }),
          })
        }
      />
      {subject?.details && subject.details.length > 0 && (
        <div className="flex flex-wrap items-baseline gap-2">
          <EventDetails
            on={kind}
            details={subject.details}
            where={details}
            isWrong={tried}
            onChoose={choose}
          />
        </div>
      )}
      <Notes {...{ kind, details, subject, knowsOpens }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label={text.howMany}
          hint={text.pointsHint}
          autoComplete="off"
          dir="ltr"
          maxLength={8}
          value={points}
          error={tried && !readPoints(points) ? text.badRulePoints : undefined}
          onChange={({ target }) => change({ points: target.value })}
          onBlur={() => change({ points: tidy(points) })}
        />
        <SelectField
          label={text.often}
          hint={text.oftenHint}
          value={often}
          options={oftens.map((value) => ({ value, label: text.oftens[value] }))}
          onChange={(often) => change({ often: often as Often })}
        />
      </div>
    </Dialog>
  );
}

/** When a rule gives no points, or fewer than someone expects. */
function Notes({
  kind,
  details,
  subject,
  knowsOpens,
}: Pick<RuleRow, 'kind' | 'details'> & { subject?: Subject; knowsOpens: boolean }) {
  const text = useWords(scoreWords);
  if (kind.startsWith('visit:')) {
    return <p className="text-small text-text-muted">{text.visitsNote}</p>;
  }
  if (kind !== 'email:opened') {
    return null;
  }
  const emails = (subject?.details?.[0]?.options ?? []).filter(({ whole }) => !whole);
  const chosen = details.email?.value as string[] | undefined;
  const single = emails.filter(({ value }) => chosen?.includes(value));
  const isMany = !chosen || single.length < chosen.length;
  // An email can choose for itself, so the setting does not say everything.
  const isOff = isMany && !knowsOpens && emails.every(({ unknown }) => unknown);
  const unknown = single.filter(({ unknown }) => unknown);
  return (
    <div role="status" className="flex flex-col gap-3">
      {isOff ? (
        <Notice tone="wait" title={text.opensOff} />
      ) : (
        isMany &&
        emails.some(({ unknown }) => unknown) && (
          <p className="text-small text-text-muted">{text.opensOffSome}</p>
        )
      )}
      {unknown.length > 0 && (
        <p className="text-small">
          {text.opensOffFor}{' '}
          {unknown.map(({ value, label }, index) => (
            <Fragment key={value}>
              {index > 0 && ', '}
              <TextLink to={`/emails/${value}`}>
                <bdi>{label}</bdi>
              </TextLink>
            </Fragment>
          ))}
          .
        </p>
      )}
      <p className="text-small text-text-muted">{text.opensNote}</p>
    </div>
  );
}

/** The rules for whoever may only see them. */
export function ShownRules({ data: { kinds, rules } }: { data: ScoreRules }) {
  const text = useWords(scoreWords);
  const say = useSayRule(kinds);
  return (
    <Section title={text.rules}>
      <Table
        label={text.rules}
        rows={rules.map(toRow)}
        rowId={({ key }) => key}
        rowLabel={say}
        empty={<Empty title={text.noRules}>{text.noRulesText}</Empty>}
        columns={[
          {
            ...{ id: 'when', title: text.when },
            cell: (row) => (
              <span className="flex flex-col whitespace-normal">
                {say(row)}
                <Closed kinds={kinds} kind={row.kind} />
              </span>
            ),
          },
          {
            id: 'points',
            title: text.howMany,
            cell: ({ points }) => <bdi dir="ltr">{points}</bdi>,
          },
          { id: 'often', title: text.often, cell: ({ often }) => text.oftens[often] },
        ]}
      />
    </Section>
  );
}

const places: Record<AlsoChanged['type'], string> = { form: '/forms', campaign: '/campaigns' };

/** The forms and campaigns that change this score themselves. */
export function AlsoChangedBy({ data: { others, hidden } }: { data: ScoreRules }) {
  const text = useWords(scoreWords);
  const { number } = useLanguage();
  const signed = (points: number) => number(points, { signDisplay: 'always' });
  return (
    <Section title={text.also} intro={text.alsoText}>
      {others.length > 0 && (
        <Table
          label={text.also}
          rows={others}
          rowId={({ id }) => id}
          rowLabel={({ name }) => name}
          columns={[
            {
              ...{ id: 'where', title: text.where },
              cell: ({ type, id, name }) => (
                <span className="whitespace-normal">
                  <TextLink to={`${places[type]}/${id}`}>
                    <bdi>{name}</bdi>
                  </TextLink>
                  <span className="block text-small text-text-muted">{text.places[type]}</span>
                </span>
              ),
            },
            {
              ...{ id: 'points', title: text.howMany },
              cell: ({ points }) => points.map(signed).join(', '),
            },
          ]}
        />
      )}
      {!others.length && !hidden && <p className="text-text-muted">{text.alsoNone}</p>}
      {hidden > 0 && (
        <p className="text-small text-text-muted">
          {text.andMore(text.alsoHidden(hidden, number(hidden)))}
        </p>
      )}
    </Section>
  );
}
