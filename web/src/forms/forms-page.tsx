import { ListChecksIcon, PlusIcon } from '@phosphor-icons/react';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Empty,
  List,
  ListItem,
  Page,
  SearchField,
  SelectField,
  Status,
  Table,
  TextLink,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { BinMenu } from '../bin/bin-menu.tsx';
import { withCategories } from '../categories/column.tsx';
import { useCategoryFilter } from '../categories/tools.tsx';
import { matches } from '../emails/find.ts';
import { emailWords } from '../emails/words.ts';
import { useListAddress } from '../list-address.ts';
import { useOpenOver } from '../over.ts';
import { usePhone } from '../use-phone.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { entryWords } from './entry-words.ts';
import { FormMenu } from './form-menu.tsx';
import { formWords } from './words.ts';

export interface FormRow {
  id: string;
  name: string;
  published: boolean;
  /** Whether the draft is newer than what visitors get. */
  changed: boolean;
  changedAt: string;
  changedBy: string | null;
  /** How many people sent it, without suspected spam. Only for who may see entries. */
  entries?: number;
}

const statuses = ['draft', 'published', 'changed'] as const;
type StatusOf = (typeof statuses)[number];
const statusOf = ({ published, changed }: Pick<FormRow, 'published' | 'changed'>): StatusOf =>
  !published ? 'draft' : changed ? 'changed' : 'published';

/** The order in the address. Without one, the names go from A to Z. */
const orders = {
  name: { id: 'name', down: false },
  'name-desc': { id: 'name', down: true },
  changed: { id: 'changed', down: true },
  'changed-asc': { id: 'changed', down: false },
};
type Order = keyof typeof orders;
const isOrder = (name: string): name is Order => Object.hasOwn(orders, name);

/** All forms. There are never so many that the server has to search in them. */
export function FormsPage() {
  const text = useWords(formWords);
  const own = useWords(words);
  const { by, someone } = useWords(emailWords);
  const { number, locale } = useLanguage();
  const phone = usePhone();
  const when = useWhen();
  const openOver = useOpenOver();
  const { may } = useUser();
  const mayEdit = may('forms.edit');
  const entry = useWords(entryWords);
  const forms = useApi<FormRow[]>('/forms');
  const { values, words: wanted, typed, type, change } = useListAddress();
  const categories = useCategoryFilter('forms');
  const status = statuses.find((status) => status === values.get('status'));
  const given = values.get('sort') ?? '';
  const order = orders[isOrder(given) ? given : 'name'];

  const make = mayEdit && (
    <Button icon={PlusIcon} onClick={() => openOver('/forms/new')}>
      {text.newForm}
    </Button>
  );
  const lastChange = ({ changedAt, changedBy }: FormRow) =>
    by(when.moment(changedAt, phone), `\u2068${changedBy ?? someone}\u2069`);
  const compare = (one: FormRow, other: FormRow) =>
    order.id === 'name'
      ? one.name.localeCompare(other.name, locale, { numeric: true })
      : one.changedAt.localeCompare(other.changedAt);
  const find = (rows: FormRow[]) =>
    rows
      .filter(
        (form) =>
          (!status || statusOf(form) === status) &&
          categories.matches(form.id) &&
          matches(wanted, form.name),
      )
      .toSorted((one, other) => (order.down ? -1 : 1) * compare(one, other));

  return (
    <Page
      title={own.forms}
      intro={phone ? undefined : text.intro}
      actions={
        <>
          {may('forms.delete') && <BinMenu kind="form" />}
          {forms.state !== 'empty' && make}
        </>
      }
    >
      <Content
        {...forms}
        {...(categories.loading && { state: 'loading' })}
        empty={
          <Empty dot icon={ListChecksIcon} title={text.none} action={make}>
            {text.noneText}
          </Empty>
        }
      >
        {(all) => {
          const rows = find(all);
          return (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <SearchField
                  label={text.search}
                  maxLength={200}
                  className="max-sm:w-full"
                  value={typed}
                  onChange={({ target }) => type(target.value)}
                />
                <div className="w-72 max-w-full max-sm:w-full">
                  <SelectField
                    hideLabel
                    label={text.status}
                    options={(['all', ...statuses] as const).map((value) => ({
                      value,
                      label: text.statuses[value],
                    }))}
                    value={status ?? 'all'}
                    onChange={(status) => change({ status: status === 'all' ? undefined : status })}
                  />
                </div>
                {categories.field}
                <p role="status" className="text-small text-text-muted">
                  {text.found(rows.length, number(rows.length))}
                </p>
              </div>
              {!rows.length ? (
                <Empty icon={ListChecksIcon} title={text.notFound}>
                  {text.notFoundText}
                </Empty>
              ) : phone ? (
                <List>
                  {rows.map((form) => (
                    <ListItem
                      key={form.id}
                      to={`/forms/${form.id}`}
                      title={form.name}
                      detail={
                        <>
                          <FormStatus {...form} />
                          <span className="block">{lastChange(form)}</span>
                          {categories.tags(form.id)}
                        </>
                      }
                    />
                  ))}
                </List>
              ) : (
                <Table
                  roomy
                  label={own.forms}
                  rows={rows}
                  rowId={({ id }) => id}
                  rowLabel={({ name }) => name}
                  sort={order}
                  onSort={({ id, down }) => {
                    // The newest change comes first, when someone starts to sort by it.
                    const isDown = id === order.id ? down : id === 'changed';
                    const next = (Object.keys(orders) as Order[]).find(
                      (name) => orders[name].id === id && orders[name].down === isDown,
                    );
                    change({ sort: next === 'name' ? undefined : next });
                  }}
                  columns={withCategories<FormRow>(
                    [
                      {
                        ...{
                          id: 'name',
                          title: text.name,
                          width: may('entries.view') ? '32%' : '41%',
                          sortable: true,
                        },
                        cell: ({ id, name }) => (
                          <TextLink alone to={`/forms/${id}`} className="text-[15px] text-text">
                            <bdi>{name}</bdi>
                          </TextLink>
                        ),
                      },
                      {
                        ...{ id: 'status', title: text.status, width: '24%' },
                        cell: (form) => <FormStatus {...form} />,
                      },
                      ...(may('entries.view')
                        ? [
                            {
                              ...{ id: 'entries', title: entry.entries, width: '13%' },
                              cell: ({ id, name, entries = 0 }: FormRow) => (
                                <TextLink
                                  alone
                                  to={`/forms/${id}/entries`}
                                  aria-label={entry.entriesOf(
                                    `\u2068${name}\u2069`,
                                    number(entries),
                                  )}
                                >
                                  {number(entries)}
                                </TextLink>
                              ),
                            },
                          ]
                        : []),
                      {
                        ...{
                          id: 'changed',
                          title: text.lastChanged,
                          width: may('entries.view') ? '24%' : '28%',
                          sortable: true,
                        },
                        cell: (form) => <span className="text-text-muted">{lastChange(form)}</span>,
                      },
                      {
                        ...{ id: 'more', title: own.actions, hideTitle: true, width: '7%' },
                        cell: (form) => (
                          <FormMenu form={form} onRenamed={forms.reload} onDeleted={forms.reload} />
                        ),
                      },
                    ],
                    categories,
                    own.categories,
                    'changed',
                  )}
                />
              )}
            </div>
          );
        }}
      </Content>
    </Page>
  );
}

/** Whether visitors can get it, and whether there is something to publish. */
export function FormStatus(form: Pick<FormRow, 'published' | 'changed'>) {
  const text = useWords(formWords);
  const status = statusOf(form);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3">
      {status !== 'draft' && <Status tone="good">{text.live}</Status>}
      {status !== 'published' && (
        <Status tone="draft">{status === 'draft' ? text.draft : text.newerDraft}</Status>
      )}
    </span>
  );
}
