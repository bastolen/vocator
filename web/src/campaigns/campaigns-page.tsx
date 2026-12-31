import { FlowArrowIcon, PlusIcon } from '@phosphor-icons/react';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Card,
  Content,
  Empty,
  Flow,
  Page,
  SearchField,
  SelectField,
  TextLink,
  useLanguage,
  useWords,
  type FlowStep,
} from '@vocator/ui-kit';

import type { Shape } from '../../../server/src/campaign-paths.ts';
import { BinMenu } from '../bin/bin-menu.tsx';
import { useCategoryFilter } from '../categories/tools.tsx';
import { matches } from '../emails/find.ts';
import { emailWords } from '../emails/words.ts';
import { useListAddress } from '../list-address.ts';
import { useOpenOver } from '../over.ts';
import { usePhone } from '../use-phone.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { CampaignMenu } from './campaign-menu.tsx';
import { CampaignStatus, type State } from './live.tsx';
import { campaignWords } from './words.ts';

interface Row {
  id: string;
  name: string;
  changedAt: string;
  changedBy: string | null;
  status: State['status'];
  /** How many contacts are in it now. */
  peopleNow: number;
  /** How many. */
  steps: number;
  shape: Shape;
}

const orders = ['changed', 'changed-asc', 'name', 'name-desc'] as const;
type Order = (typeof orders)[number];

const drawingOf = ({ next = [] }: Shape): FlowStep => ({ people: 0, next: next.map(drawingOf) });

/** All campaigns. There are never so many that the server has to search in them. */
export function CampaignsPage() {
  const text = useWords(campaignWords);
  const own = useWords(words);
  const { someone } = useWords(emailWords);
  const { number, locale } = useLanguage();
  const phone = usePhone();
  const when = useWhen();
  const openOver = useOpenOver();
  const { may } = useUser();
  const mayEdit = may('campaigns.edit');
  const campaigns = useApi<Row[]>('/campaigns');
  const { values, words: wanted, typed, type, change } = useListAddress();
  const categories = useCategoryFilter('campaigns');
  const order: Order = orders.find((order) => order === values.get('sort')) ?? 'changed';

  const make = mayEdit && (
    <Button icon={PlusIcon} onClick={() => openOver('/campaigns/new')}>
      {text.newCampaign}
    </Button>
  );
  const compare = (one: Row, other: Row) =>
    order.startsWith('name')
      ? one.name.localeCompare(other.name, locale, { numeric: true })
      : other.changedAt.localeCompare(one.changedAt);
  const isTurned = order === 'name-desc' || order === 'changed-asc';

  return (
    <Page
      title={own.campaigns}
      intro={phone ? undefined : text.intro}
      actions={
        <>
          {may('campaigns.delete') && <BinMenu kind="campaign" />}
          {campaigns.state !== 'empty' && make}
        </>
      }
    >
      <Content
        {...campaigns}
        {...(categories.loading && { state: 'loading' })}
        empty={
          <Empty dot icon={FlowArrowIcon} title={text.none} action={make}>
            {text.noneText}
          </Empty>
        }
      >
        {(all) => {
          const rows = all
            .filter(({ id, name }) => categories.matches(id) && matches(wanted, name))
            .toSorted((one, other) => (isTurned ? -1 : 1) * compare(one, other));
          return (
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-center gap-3">
                <SearchField
                  label={text.search}
                  maxLength={200}
                  className="max-sm:w-full"
                  value={typed}
                  onChange={({ target }) => type(target.value)}
                />
                <div className="w-56 max-w-full max-sm:w-full">
                  <SelectField
                    hideLabel
                    label={text.sort}
                    options={orders.map((value) => ({ value, label: text.sorts[value] }))}
                    value={order}
                    onChange={(sort) => change({ sort: sort === 'changed' ? undefined : sort })}
                  />
                </div>
                {categories.field}
                <p role="status" className="text-small text-text-muted">
                  {text.found(rows.length, number(rows.length))}
                </p>
              </div>
              {rows.length ? (
                <ul className="grid grid-cols-3 gap-5 max-xl:grid-cols-2 max-md:grid-cols-1">
                  {rows.map((campaign) => {
                    const { id, name, steps, shape, status, peopleNow } = campaign;
                    const { changedAt, changedBy } = campaign;
                    return (
                      <li key={id} className="grid">
                        <Card className="relative flex flex-col hover:shadow-[0_0_0_1px_var(--color-control-border)]">
                          <Flow
                            draft
                            height={60}
                            label={text.shape(steps, number(steps))}
                            start={drawingOf(shape)}
                          />
                          <h2 className="mt-4 text-base wrap-anywhere">
                            {/* The whole card is the link, and the menu lies over it. */}
                            <TextLink
                              alone
                              to={`/campaigns/${id}`}
                              className="text-text after:absolute after:inset-0"
                            >
                              <bdi>{name}</bdi>
                            </TextLink>
                          </h2>
                          <p className="text-text-muted">
                            {text.changedBy(
                              when.moment(changedAt, phone),
                              `\u2068${changedBy ?? someone}\u2069`,
                            )}
                          </p>
                          {categories.tags(id) && <div className="mt-2">{categories.tags(id)}</div>}
                          <div className="mt-auto flex items-center justify-between pt-4">
                            <span className="flex flex-wrap items-center gap-x-3 text-small">
                              <CampaignStatus status={status} />
                              {peopleNow > 0 && text.peopleNow(peopleNow, number(peopleNow))}
                            </span>
                            <span className="relative -me-2 -mb-2">
                              <CampaignMenu
                                campaign={campaign}
                                onRenamed={campaigns.reload}
                                onCategories={categories.reload}
                                onDeleted={campaigns.reload}
                              />
                            </span>
                          </div>
                        </Card>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <Empty icon={FlowArrowIcon} title={text.notFound}>
                  {text.notFoundText}
                </Empty>
              )}
            </div>
          );
        }}
      </Content>
    </Page>
  );
}
