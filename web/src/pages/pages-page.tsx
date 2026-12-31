import { BrowserIcon, HouseIcon, PlusIcon } from '@phosphor-icons/react';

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
import { PageLink } from './address.tsx';
import { PageMenu } from './page-menu.tsx';
import { pageWords } from './words.ts';

export interface PageRow {
  id: string;
  name: string;
  address: string;
  isHome: boolean;
  published: boolean;
  /** Whether the draft is newer than what visitors get. */
  changed: boolean;
  changedAt: string;
  changedBy: string | null;
  /** In the last 30 days. */
  views: number;
}

const statuses = ['draft', 'published', 'changed'] as const;
type StatusOf = (typeof statuses)[number];
const statusOf = ({ published, changed }: Pick<PageRow, 'published' | 'changed'>): StatusOf =>
  !published ? 'draft' : changed ? 'changed' : 'published';

/** The order in the address. Without one, the names go from A to Z. */
const orders = {
  name: { id: 'name', down: false },
  'name-desc': { id: 'name', down: true },
  views: { id: 'views', down: true },
  'views-asc': { id: 'views', down: false },
  changed: { id: 'changed', down: true },
  'changed-asc': { id: 'changed', down: false },
};
type Order = keyof typeof orders;
const isOrder = (name: string): name is Order => Object.hasOwn(orders, name);

/** All landing pages. There are never so many that the server has to search in them. */
export function PagesPage() {
  const text = useWords(pageWords);
  const own = useWords(words);
  const { by, someone } = useWords(emailWords);
  const { number, locale } = useLanguage();
  const phone = usePhone();
  const when = useWhen();
  const openOver = useOpenOver();
  const { may } = useUser();
  const mayEdit = may('pages.edit');
  const pages = useApi<{ pages: PageRow[]; publicUrl: string }>('/pages');
  const isEmpty = pages.data?.pages.length === 0;
  const { values, words: wanted, typed, type, change } = useListAddress();
  const categories = useCategoryFilter('pages');
  const status = statuses.find((status) => status === values.get('status'));
  const given = values.get('sort') ?? '';
  const order = orders[isOrder(given) ? given : 'name'];

  const make = mayEdit && (
    <Button icon={PlusIcon} onClick={() => openOver('/pages/new')}>
      {text.newPage}
    </Button>
  );
  const lastChange = ({ changedAt, changedBy }: PageRow) =>
    by(when.moment(changedAt, phone), `\u2068${changedBy ?? someone}\u2069`);
  const compare = (one: PageRow, other: PageRow) =>
    order.id === 'name'
      ? one.name.localeCompare(other.name, locale, { numeric: true })
      : order.id === 'views'
        ? one.views - other.views
        : one.changedAt.localeCompare(other.changedAt);
  const find = (rows: PageRow[]) =>
    rows
      .filter(
        (page) =>
          (!status || statusOf(page) === status) &&
          categories.matches(page.id) &&
          matches(wanted, page.name, page.address),
      )
      .toSorted((one, other) => (order.down ? -1 : 1) * compare(one, other));

  return (
    <Page
      title={own.pages}
      intro={phone ? undefined : text.intro}
      actions={
        <>
          {may('pages.delete') && <BinMenu kind="page" />}
          {!isEmpty && make}
        </>
      }
    >
      <Content
        {...pages}
        {...(isEmpty && { state: 'empty' })}
        {...(categories.loading && { state: 'loading' })}
        empty={
          <Empty dot icon={BrowserIcon} title={text.none} action={make}>
            {text.noneText}
          </Empty>
        }
      >
        {({ pages: all, publicUrl }) => {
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
                <Empty icon={BrowserIcon} title={text.notFound}>
                  {text.notFoundText}
                </Empty>
              ) : phone ? (
                <List>
                  {rows.map((page) => (
                    <ListItem
                      key={page.id}
                      to={`/pages/${page.id}`}
                      title={page.name}
                      detail={
                        <>
                          <PageStatus {...page} />
                          <bdi className="block">/{page.address}</bdi>
                          <span className="block">
                            {text.viewsOf(page.views, number(page.views))}
                          </span>
                          <span className="block">{lastChange(page)}</span>
                          {categories.tags(page.id)}
                        </>
                      }
                    />
                  ))}
                </List>
              ) : (
                <Table
                  roomy
                  label={own.pages}
                  rows={rows}
                  rowId={({ id }) => id}
                  rowLabel={({ name }) => name}
                  sort={order}
                  onSort={({ id, down }) => {
                    // The newest change and the most views come first, when someone starts to sort.
                    const isDown = id === order.id ? down : id !== 'name';
                    const next = (Object.keys(orders) as Order[]).find(
                      (name) => orders[name].id === id && orders[name].down === isDown,
                    );
                    change({ sort: next === 'name' ? undefined : next });
                  }}
                  columns={withCategories<PageRow>(
                    [
                      {
                        ...{ id: 'name', title: text.name, width: '28%', sortable: true },
                        cell: ({ id, name }) => (
                          <TextLink alone to={`/pages/${id}`} className="text-[15px] text-text">
                            <bdi>{name}</bdi>
                          </TextLink>
                        ),
                      },
                      {
                        ...{ id: 'address', title: text.address, width: '19%' },
                        cell: ({ address, published }) => (
                          <PageLink
                            url={published && `${publicUrl}/${address}`}
                            address={address}
                          />
                        ),
                      },
                      {
                        ...{ id: 'status', title: text.status, width: '18%' },
                        cell: (page) => <PageStatus {...page} />,
                      },
                      {
                        ...{ id: 'views', title: text.views30, width: '13%', sortable: true },
                        cell: ({ views }) => number(views),
                      },
                      {
                        ...{ id: 'changed', title: text.lastChanged, width: '16%', sortable: true },
                        cell: (page) => <span className="text-text-muted">{lastChange(page)}</span>,
                      },
                      {
                        ...{ id: 'more', title: own.actions, hideTitle: true, width: '6%' },
                        cell: (page) => (
                          <PageMenu page={page} onChanged={pages.reload} onDeleted={pages.reload} />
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
export function PageStatus(page: Pick<PageRow, 'published' | 'changed' | 'isHome'>) {
  const text = useWords(pageWords);
  const status = statusOf(page);
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3">
      {page.isHome && (
        <Status tone="quiet" icon={HouseIcon}>
          {text.homePage}
        </Status>
      )}
      {status !== 'draft' && <Status tone="good">{text.live}</Status>}
      {status !== 'published' && (
        <Status tone="draft">{status === 'draft' ? text.draft : text.newerDraft}</Status>
      )}
    </span>
  );
}
