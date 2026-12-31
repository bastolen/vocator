import {
  ColumnsIcon,
  DotsThreeIcon,
  FileArrowDownIcon,
  FileArrowUpIcon,
  FunnelSimpleIcon,
  ListChecksIcon,
  PlusIcon,
  UsersIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';

import { api, useUser } from '@vocator/plugin-kit/screen';
import {
  Avatar,
  Button,
  Checkbox,
  Content,
  Empty,
  FilterChip,
  IconButton,
  List,
  ListItem,
  Menu,
  Notice,
  Page,
  Pages,
  Row,
  SearchField,
  Stack,
  Switch,
  Table,
  TextLink,
  useLanguage,
  useWords,
  type MenuItem,
} from '@vocator/ui-kit';

import { allRules } from '../../../server/src/rules.ts';
import { ErrorBoundary } from '../error-boundary.tsx';
import type { ContactField } from '../fields/use-fields.ts';
import { importWords } from '../imports/words.ts';
import { readNames, readPage, useListAddress, writeNames } from '../list-address.ts';
import { useOpenOver } from '../over.ts';
import type { Score } from '../scores/use-scores.ts';
import { noRules } from '../segments/rule-editor.tsx';
import { segmentWords } from '../segments/words.ts';
import { sure } from '../sure.ts';
import { useNewest } from '../use-newest.ts';
import { usePhone } from '../use-phone.ts';
import { useQuickTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { bulkWords } from './bulk-words.ts';
import { BulkActions, BulkProgress, useMaySelect } from './bulk.tsx';
import {
  columnOfScore,
  Points,
  useColumns,
  useColumnValues,
  type ContactColumn,
} from './columns.tsx';
import { exportWords } from './export-words.ts';
import { ExportDialog } from './export.tsx';
import { Filter } from './filter.tsx';
import { useBulkChanges, useSelection } from './use-bulk.ts';
import {
  forPlugins,
  hasName,
  useAboutContacts,
  useNameOf,
  useSearch,
  type AboutContacts,
  type ListedContact,
  type Search,
} from './use-contacts.ts';
import { contactWords } from './words.ts';

/** The order in the address. Without one, who did something last is first. */
const orders: Record<string, Pick<Search, 'sort' | 'down'>> = {
  'activity-asc': { sort: 'activity', down: false },
  added: { sort: 'added', down: true },
  'added-asc': { sort: 'added', down: false },
  name: { sort: 'name', down: false },
  'name-desc': { sort: 'name', down: true },
};
const usual: Pick<Search, 'sort' | 'down'> = { sort: 'activity', down: true };
const nameOfOrder = ({ sort, down }: Pick<Search, 'sort' | 'down'>) =>
  sort.startsWith('score:')
    ? `${sort}${down ? '' : '-asc'}`
    : Object.keys(orders).find(
        (name) => sure(orders[name]).sort === sort && sure(orders[name]).down === down,
      );

/** The order of an address. One of a score that is gone, or that this person may not see, is the usual one. */
function readOrder(name: string, { scores = [] }: Pick<AboutContacts, 'scores'> = {}) {
  if (Object.hasOwn(orders, name)) {
    return sure(orders[name]);
  }
  const down = !name.endsWith('-asc');
  const score = scores.find((score) => columnOfScore(score) === name.replace(/-asc$/, ''));
  return score ? { sort: columnOfScore(score), down } : usual;
}

/** The list of contacts, with search, filters, and what someone can do with several at once. */
export function ContactsPage() {
  const text = useWords(contactWords);
  const own = useWords(words);
  const segment = useWords(segmentWords);
  const many = useWords(bulkWords);
  const imports = useWords(importWords);
  const file = useWords(exportWords);
  const { number } = useLanguage();
  const phone = usePhone();
  const openOver = useOpenOver();
  const navigate = useNavigate();
  const { may } = useUser();
  const mayEdit = may('contacts.edit');
  const [exports, setExports] = useState(false);
  const { values, words: query, typed, type, change, filter, changeFilter } = useListAddress();
  const filterId = useId();
  const [showsFilter, setShowsFilter] = useState(false);
  /** The button for it goes away, so the keyboard goes to the one that is always there. */
  function clearFilter() {
    changeFilter(noRules);
    document.getElementById(`${filterId}-button`)?.focus();
  }
  const sort = values.get('sort') ?? '';
  const about = useAboutContacts();
  const order = readOrder(sort, about.data);
  const only = values.get('changes');
  const importId = values.get('import');
  const search: Search = {
    ...order,
    ...{ query, page: readPage(values), anonymous: values.get('anonymous') === 'yes' },
    ...(filter && { rules: filter }),
    ...(importId && {
      import: { id: importId, ...((only === 'added' || only === 'changed') && { only }) },
    }),
  };
  // Which scores there are says in what order the list is.
  const isWaiting = sort.startsWith('score:') && !about.data && about.state === 'loading';
  const found = useSearch(search, !isWaiting);
  const total = found.data?.total;
  const columns = useColumns(
    about.data?.fields.filter(({ sensitive }) => !sensitive || sure(about.data).maySeeSensitive),
    about.data?.scores,
  );
  // Of the address, then what this person chose, and else what everyone starts with.
  const [justChosen, setJustChosen] = useState<string[]>();
  const atFirst = columns.filter((column) => column.atFirst).map(({ id }) => id);
  const shown = readNames(values, 'columns') ?? justChosen ?? about.data?.columns ?? atFirst;
  const quickly = useQuickTask();
  function toggle(id: string) {
    const next = shown.includes(id) ? shown.filter((other) => other !== id) : [...shown, id];
    setJustChosen(next);
    // Only a change here goes in the address, never what was saved before. It is no step to go back
    // to, because it is also saved.
    const known = columns.map(({ id }) => id).filter((id) => next.includes(id));
    change({ columns: writeNames(known, atFirst) }, { replace: true });
    void quickly(() => api('/contacts/columns', { method: 'PUT', json: { columns: next } }));
  }

  const onPage = found.data?.contacts.map(({ id }) => id) ?? [];
  const selection = useSelection(search, onPage);
  const maySelect = useMaySelect();
  // A phone has no room for a box in front of every contact, so there they come after a button.
  const [selects, setSelects] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const changes = useBulkChanges(() => {
    found.reload();
    about.reload();
  });
  /** The bar goes away with it, so the keyboard goes back to the list. */
  function clearSelection() {
    selection.clear();
    setSelects(false);
    setTimeout(() => list.current?.focus({ preventScroll: true }));
  }
  const chosen = selection.all ? (total ?? 0) : selection.ids.length;
  const pageTicked = onPage.length > 0 && onPage.every((id) => selection.ids.includes(id));

  // A page that is not there any more, such as in an old link.
  const lastPage = found.data && Math.max(1, Math.ceil(found.data.total / found.data.pageSize));
  const goTo = useNewest(change);
  const { current: isCurrent } = found;
  useEffect(() => {
    if (isCurrent && lastPage && search.page > lastPage) {
      goTo.current({ page: lastPage > 1 ? String(lastPage) : undefined }, { replace: true });
    }
  }, [isCurrent, lastPage, search.page, goTo]);

  const add = () => openOver('/contacts/new');
  const nothingYet =
    total === 0 && !search.query.trim() && !search.anonymous && !filter && !importId;
  const more: MenuItem[] = [];
  if (mayEdit) {
    const onSelect = () => void navigate('/contacts/import');
    more.push({ label: imports.import, icon: FileArrowUpIcon, onSelect });
  }
  if (may('contacts.export') && total) {
    const onSelect = () => setExports(true);
    more.push({ label: file.export, icon: FileArrowDownIcon, onSelect });
  }
  return (
    <Page
      title={own.contacts}
      // The line is there from the start, so the list does not move when the number comes in.
      intro={
        nothingYet ? undefined : total === undefined ? '\u00a0' : text.count(total, number(total))
      }
      actions={
        !nothingYet && (
          <>
            {more.length > 0 && (
              <Menu
                align="end"
                items={more}
                trigger={(open) => (
                  <IconButton {...open} outlined icon={DotsThreeIcon} label={many.more} />
                )}
              />
            )}
            {/* It gets shorter where it does not fit next to the title, also in Dutch. */}
            {mayEdit && (
              <Button icon={PlusIcon} aria-label={text.newContact} onClick={add}>
                <span className="max-[419px]:hidden">{text.newContact}</span>
                <span className="max-[359px]:hidden min-[420px]:hidden">{text.newShort}</span>
              </Button>
            )}
          </>
        )
      }
    >
      {(!nothingYet || about.data?.hasAnonymous) && (
        <Row className="gap-x-5 gap-y-2.5">
          <SearchField
            label={text.search}
            autoComplete="off"
            className="max-sm:w-full"
            value={typed}
            maxLength={200}
            onChange={(event) => type(event.target.value)}
          />
          {(about.data?.hasAnonymous || search.anonymous) && (
            <div className="max-sm:w-full">
              <Switch
                label={text.showAnonymous}
                on={search.anonymous}
                onChange={(on) => change({ anonymous: on ? 'yes' : undefined, page: undefined })}
              />
            </div>
          )}
          {importId && (
            <FilterChip
              field={imports.filter}
              onRemove={() => change({ import: undefined, changes: undefined, page: undefined })}
            >
              {only === 'added'
                ? imports.filterAdded(found.data?.import ?? '…')
                : (found.data?.import ?? '…')}
            </FilterChip>
          )}
          <span role="status" className="ms-auto">
            {/* Everyone else sees the number under the title change. */}
            <span className="sr-only">
              {(search.query.trim() || filter) &&
                found.current &&
                found.data &&
                text.found(found.data.total, number(found.data.total))}
            </span>
          </span>
          <Button
            type="button"
            kind="second"
            icon={FunnelSimpleIcon}
            id={`${filterId}-button`}
            aria-expanded={showsFilter}
            aria-controls={filterId}
            onClick={() => setShowsFilter(!showsFilter)}
          >
            {segment.filter}
            {filter && (
              <span className="rounded-tag bg-selected px-1.5 text-small">
                <span aria-hidden>{number(allRules(filter).length)}</span>
                <span className="sr-only">{segment.filterCount(allRules(filter).length)}</span>
              </span>
            )}
          </Button>
          {phone && maySelect && (
            <Button
              type="button"
              kind="second"
              icon={selects ? XIcon : ListChecksIcon}
              onClick={() => (selects ? clearSelection() : setSelects(true))}
            >
              {selects ? own.cancel : many.select}
            </Button>
          )}
          {!phone && (
            <Menu
              align="end"
              items={columns.map(({ id, title, part }) => ({
                label: part ? own.fromPlugin(title, part.pluginName) : title,
                checked: shown.includes(id),
                several: true,
                onSelect: () => toggle(id),
              }))}
              trigger={(open) => (
                <Button {...open} kind="second" icon={ColumnsIcon}>
                  {text.columns}
                </Button>
              )}
            />
          )}
        </Row>
      )}
      {showsFilter && (
        <Filter id={filterId} filter={filter} onChange={changeFilter} onClear={clearFilter} />
      )}
      <BulkProgress changes={changes.busy} onStop={changes.stop} />
      {found.refused ? (
        <Notice
          tone="wait"
          title={segment.filterFailed}
          action={
            <Button kind="second" onClick={clearFilter}>
              {segment.clearFilter}
            </Button>
          }
        >
          {segment.filterFailedText}
        </Notice>
      ) : (
        <div ref={list} tabIndex={-1} className="rounded-control outline-offset-4">
          <Content
            state={found.state}
            offline={found.offline}
            data={found.data}
            onRetry={found.onRetry}
          >
            {({ contacts, total, pageSize }) =>
              total === 0 ? (
                nothingYet ? (
                  <Empty
                    dot
                    icon={UsersIcon}
                    title={text.none}
                    action={
                      mayEdit && (
                        <Row className="justify-center">
                          <Button icon={PlusIcon} onClick={add}>
                            {text.newContact}
                          </Button>
                          <Button kind="second" icon={FileArrowUpIcon} to="/contacts/import">
                            {imports.title}
                          </Button>
                        </Row>
                      )
                    }
                  >
                    {text.noneText}
                  </Empty>
                ) : (
                  <Empty
                    icon={UsersIcon}
                    title={text.noneFound}
                    action={
                      search.query ? (
                        <Button kind="second" onClick={() => type('')}>
                          {text.clearSearch}
                        </Button>
                      ) : (
                        filter && (
                          <Button kind="second" onClick={clearFilter}>
                            {segment.clearFilter}
                          </Button>
                        )
                      )
                    }
                  >
                    {search.query && text.noneFoundText}
                  </Empty>
                )
              ) : (
                <Stack>
                  {maySelect && !selection.all && total > onPage.length && pageTicked && (
                    <Row className="gap-x-3 gap-y-1">
                      <span>{many.pageSelected(onPage.length, number(onPage.length))}</span>
                      <Button
                        kind="quiet"
                        onClick={() => {
                          selection.selectAll();
                          list.current?.focus({ preventScroll: true });
                        }}
                      >
                        {many.selectAll(total, number(total))}
                      </Button>
                    </Row>
                  )}
                  {phone ? (
                    <PhoneList
                      contacts={contacts}
                      score={about.data?.scores?.find((one) => columnOfScore(one) === order.sort)}
                      selected={selects ? selection.ids : undefined}
                      onSelect={selection.select}
                    />
                  ) : (
                    <ContactTable
                      contacts={contacts}
                      fields={about.data?.fields}
                      columns={columns.filter(({ id }) => shown.includes(id))}
                      search={search}
                      selected={selection.ids}
                      onSelect={maySelect ? selection.select : undefined}
                      onSort={(order) => change({ sort: nameOfOrder(order), page: undefined })}
                    />
                  )}
                  {total > pageSize && (
                    <Pages
                      page={search.page}
                      pageSize={pageSize}
                      total={total}
                      onPage={(page) => change({ page: page > 1 ? String(page) : undefined })}
                    />
                  )}
                  {maySelect && selection.any && (
                    <BulkActions
                      target={selection.target}
                      selected={chosen}
                      label={many[selection.all ? 'allSelected' : 'selected'](
                        chosen,
                        number(chosen),
                      )}
                      about={about.data}
                      order={order}
                      shown={shown}
                      onClear={clearSelection}
                      onStarted={(change) => {
                        clearSelection();
                        changes.take(change);
                        // How far it is stands above the list.
                        if (!change.ended) {
                          scrollTo({ top: 0 });
                        }
                      }}
                    />
                  )}
                </Stack>
              )
            }
          </Content>
        </div>
      )}
      {exports && (
        <ExportDialog
          target={selection.everyone}
          selected={total ?? 0}
          name={own.contacts}
          order={order}
          shown={shown}
          onClose={() => setExports(false)}
        />
      )}
    </Page>
  );
}

/** What stands under the name. Without a name, the email address is there already. */
const detailOf = (contact: ListedContact) => (hasName(contact) ? contact.email : null);

function ContactTable({
  contacts,
  fields,
  columns,
  search,
  selected,
  onSelect,
  onSort,
}: {
  contacts: ListedContact[];
  fields?: ContactField[];
  columns: ContactColumn[];
  search: Search;
  selected: string[];
  onSelect?: (ids: string[]) => void;
  onSort: (change: Pick<Search, 'sort' | 'down'>) => void;
}) {
  const own = useWords(words);
  const nameOf = useNameOf();
  const values = useColumnValues(columns, contacts);
  return (
    <Table
      roomy
      label={own.contacts}
      rows={contacts}
      rowId={({ id }) => id}
      rowLabel={nameOf}
      selected={selected}
      onSelect={onSelect}
      sort={{ id: search.sort, down: search.down }}
      // The newest first, and names from A to Z.
      onSort={({ id, down }) =>
        onSort({ sort: id as Search['sort'], down: id === search.sort ? down : id !== 'name' })
      }
      columns={[
        {
          id: 'name',
          title: own.name,
          sortable: true,
          width: '28%',
          cell: (contact) => (
            <span className="flex min-w-52 items-center gap-3">
              <Avatar name={nameOf(contact)} size={40} />
              <span className="min-w-0">
                <TextLink
                  alone
                  to={`/contacts/${contact.id}`}
                  className="text-[15px] wrap-anywhere text-text"
                >
                  <bdi>{nameOf(contact)}</bdi>
                </TextLink>
                {/* It is in a column of its own already. */}
                {!columns.some(({ id }) => id === 'email') && (
                  <span className="block text-small wrap-anywhere text-text-muted">
                    <bdi>{detailOf(contact)}</bdi>
                  </span>
                )}
              </span>
            </span>
          ),
        },
        ...columns.map(({ id, title, sortable, Cell, load, part }) => ({
          ...{ id, title, sortable },
          cell: (contact: ListedContact) => {
            const known = values[id];
            const problem = <span className="text-text-muted">{own.partFailed}</span>;
            if (part?.failed || known === 'failed') {
              return problem;
            }
            if (!Cell || (load && !known)) {
              return null;
            }
            return (
              <ErrorBoundary instead={problem} retryOn={contact}>
                <Cell
                  contact={part ? forPlugins(contact, fields) : contact}
                  value={known?.[contact.id]}
                />
              </ErrorBoundary>
            );
          },
        })),
      ]}
    />
  );
}

function PhoneList({
  contacts,
  score,
  selected,
  onSelect,
}: {
  contacts: ListedContact[];
  /** The one that the list is in the order of. It then stands where the last activity is. */
  score?: Score;
  /** Without this, a contact opens its own page. */
  selected?: string[];
  onSelect: (ids: string[]) => void;
}) {
  const own = useWords(words);
  const many = useWords(bulkWords);
  const nameOf = useNameOf();
  const when = useWhen();
  if (selected) {
    const all = contacts.every(({ id }) => selected.includes(id));
    return (
      <div role="group" aria-label={own.contacts}>
        <Checkbox
          label={many.wholePage}
          checked={all}
          onChange={() => onSelect(all ? [] : contacts.map(({ id }) => id))}
        />
        <List>
          {contacts.map((contact) => {
            const { id } = contact;
            const on = selected.includes(id);
            return (
              <li key={id} className="flex min-h-[62px] items-center">
                <Checkbox
                  label={nameOf(contact)}
                  hint={detailOf(contact) ?? contact.phone ?? undefined}
                  checked={on}
                  onChange={() =>
                    onSelect(on ? selected.filter((other) => other !== id) : [...selected, id])
                  }
                />
              </li>
            );
          })}
        </List>
      </div>
    );
  }
  return (
    <List>
      {contacts.map((contact) => (
        <ListItem
          key={contact.id}
          to={`/contacts/${contact.id}`}
          before={<Avatar name={nameOf(contact)} size={46} />}
          title={nameOf(contact)}
          detail={detailOf(contact) ?? contact.phone}
          after={
            score ? (
              <Points contact={contact} score={score} />
            ) : (
              contact.activeAt && when.moment(contact.activeAt, true)
            )
          }
        />
      ))}
    </List>
  );
}
