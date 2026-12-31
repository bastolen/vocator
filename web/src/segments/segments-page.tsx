import { FunnelSimpleIcon, PlusIcon } from '@phosphor-icons/react';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Empty,
  List,
  ListItem,
  Page,
  SearchField,
  Table,
  TextLink,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { BinMenu } from '../bin/bin-menu.tsx';
import { withCategories } from '../categories/column.tsx';
import { useCategoryFilter } from '../categories/tools.tsx';
import { matches } from '../emails/find.ts';
import { useListAddress } from '../list-address.ts';
import { useOpenOver } from '../over.ts';
import { usePhone } from '../use-phone.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { SegmentMenu } from './segment-menu.tsx';
import type { SegmentRow } from './use-segments.ts';
import { segmentWords } from './words.ts';

export function SegmentsPage() {
  const text = useWords(segmentWords);
  const own = useWords(words);
  const { number, date } = useLanguage();
  const phone = usePhone();
  const when = useWhen();
  const openOver = useOpenOver();
  const { may } = useUser();
  const mayEdit = may('segments.edit');
  const segments = useApi<SegmentRow[]>('/segments');
  const { words: wanted, typed, type } = useListAddress();
  const categories = useCategoryFilter('segments');
  const make = mayEdit && (
    <Button icon={PlusIcon} onClick={() => openOver('/segments/new')}>
      {text.newSegment}
    </Button>
  );
  return (
    <Page
      title={own.segments}
      actions={
        <>
          {may('segments.delete') && <BinMenu kind="segment" />}
          {segments.state !== 'empty' && make}
        </>
      }
    >
      <Content
        {...segments}
        {...(categories.loading && { state: 'loading' })}
        empty={
          <Empty dot icon={FunnelSimpleIcon} title={text.none} action={make}>
            {text.noneText}
          </Empty>
        }
      >
        {(all) => {
          const rows = all.filter(
            ({ id, name, description }) =>
              categories.matches(id) && matches(wanted, name, description),
          );
          return (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <SearchField
                  label={text.searchSegments}
                  maxLength={200}
                  className="max-sm:w-full"
                  value={typed}
                  onChange={({ target }) => type(target.value)}
                />
                {categories.field}
                <p role="status" className="text-small text-text-muted">
                  {text.found(rows.length, number(rows.length))}
                </p>
              </div>
              {!rows.length ? (
                <Empty icon={FunnelSimpleIcon} title={text.notFound}>
                  {text.notFoundText}
                </Empty>
              ) : phone ? (
                <List>
                  {rows.map(({ id, name, people }) => (
                    <ListItem
                      key={id}
                      to={`/segments/${id}`}
                      title={name}
                      detail={
                        <>
                          <span className="block">{text.peopleCount(people, number(people))}</span>
                          {categories.tags(id)}
                        </>
                      }
                    />
                  ))}
                </List>
              ) : (
                <Table
                  roomy
                  label={own.segments}
                  rows={rows}
                  rowId={({ id }) => id}
                  rowLabel={({ name }) => name}
                  columns={withCategories<SegmentRow>(
                    [
                      {
                        ...{ id: 'name', title: text.name, width: '36%' },
                        cell: ({ id, name, description }) => (
                          <>
                            <TextLink
                              alone
                              to={`/segments/${id}`}
                              className="text-[15px] text-text"
                            >
                              <bdi>{name}</bdi>
                            </TextLink>
                            {description && (
                              <bdi className="block text-small wrap-anywhere text-text-muted">
                                {description}
                              </bdi>
                            )}
                          </>
                        ),
                      },
                      {
                        ...{ id: 'people', title: text.people, width: '11%' },
                        cell: ({ people }) => number(people),
                      },
                      {
                        ...{ id: 'email', title: text.withEmail, width: '14%' },
                        cell: ({ withEmail }) => number(withEmail),
                      },
                      {
                        ...{ id: 'phone', title: text.withPhone, width: '14%' },
                        cell: ({ withPhone }) => number(withPhone),
                      },
                      {
                        ...{ id: 'updated', title: text.updated, width: '18%' },
                        cell: ({ updatedAt }) => (
                          <span className="text-text-muted">
                            {updatedAt ? (
                              <time
                                dateTime={updatedAt}
                                title={date(updatedAt, { dateStyle: 'full', timeStyle: 'short' })}
                              >
                                {when.moment(updatedAt)}
                              </time>
                            ) : (
                              text.notYet
                            )}
                          </span>
                        ),
                      },
                      {
                        ...{ id: 'more', title: own.actions, hideTitle: true, width: '7%' },
                        cell: (segment) => (
                          <SegmentMenu
                            segment={segment}
                            onChanged={segments.reload}
                            onDeleted={segments.reload}
                          />
                        ),
                      },
                    ],
                    categories,
                    own.categories,
                    'updated',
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
