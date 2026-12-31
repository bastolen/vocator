import { DotsThreeIcon, FolderMinusIcon, FolderSimpleIcon, PlusIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';

import { api, ApiError, useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Empty,
  Glyph,
  IconButton,
  List,
  ListItem,
  Menu,
  Page,
  SearchField,
  SelectField,
  Table,
  TextLink,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { isolate } from '../activity-sentence.ts';
import { CampaignStatus } from '../campaigns/live.tsx';
import { State as EmailState } from '../emails/emails-page.tsx';
import { matches } from '../emails/find.ts';
import { emailWords } from '../emails/words.ts';
import { FormStatus } from '../forms/forms-page.tsx';
import { lastAddress, useListAddress } from '../list-address.ts';
import { PageStatus } from '../pages/pages-page.tsx';
import { segmentWords } from '../segments/words.ts';
import { sure } from '../sure.ts';
import { usePhone } from '../use-phone.ts';
import { useQuickTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { AddItems } from './add-items.tsx';
import { CategoryMenu } from './category-menu.tsx';
import { useKind, type Group, type Item } from './kinds.ts';
import { categoryWords } from './words.ts';

interface Category {
  id: string;
  name: string;
  description: string;
  /** How many items are in it, also those that this person may not see. */
  all: number;
  groups: (Group & { mayEdit: boolean })[];
  /** Whether there is a kind that this person may put in it. */
  mayAdd: boolean;
}

const list = '/categories';

export function CategoryPage() {
  const { id } = useParams();
  return <LoadedCategory key={id} id={sure(id)} />;
}

function LoadedCategory({ id }: { id: string }) {
  const text = useWords(categoryWords);
  const own = useWords(words);
  const navigate = useNavigate();
  const { error, ...category } = useApi<Category>(`/categories/${id}`);
  if (category.data) {
    return <OneCategory category={category.data} reload={category.reload} />;
  }
  const isGone = error instanceof ApiError && [400, 404].includes(error.status);
  return (
    <Page title={isGone ? text.gone : own.categories} back={lastAddress(list)}>
      {isGone ? (
        <Empty
          dot="look"
          icon={FolderSimpleIcon}
          title={text.gone}
          action={<Button onClick={() => navigate(lastAddress(list))}>{text.toCategories}</Button>}
        >
          {text.goneText}
        </Empty>
      ) : (
        <Content {...category} kind="text">
          {() => null}
        </Content>
      )}
    </Page>
  );
}

/** Everything in one category, with a list for each kind. */
function OneCategory({ category, reload }: { category: Category; reload: () => void }) {
  const text = useWords(categoryWords);
  const { number } = useLanguage();
  const navigate = useNavigate();
  const kindOf = useKind();
  const { values, words: wanted, typed, type, change } = useListAddress();
  const [adding, setAdding] = useState(false);
  const { id, name, description, all, groups, mayAdd } = category;
  const only = groups.find(({ kind }) => kind === values.get('kind'))?.kind;
  const count = (groups: Group[]) => groups.reduce((sum, { items }) => sum + items.length, 0);
  const seen = count(groups);
  const hidden = all - seen;
  const shown = groups
    .filter(({ kind }) => !only || kind === only)
    .map((group) => ({ ...group, items: group.items.filter(({ name }) => matches(wanted, name)) }))
    .filter(({ items }) => items.length);
  const add = mayAdd && (
    <Button icon={PlusIcon} onClick={() => setAdding(true)}>
      {text.addItems}
    </Button>
  );
  return (
    <Page
      title={name}
      intro={description ? <bdi>{description}</bdi> : undefined}
      back={lastAddress(list)}
      actions={
        <>
          <CategoryMenu
            category={category}
            onChanged={reload}
            onDeleted={() => navigate(lastAddress(list), { replace: true })}
          />
          {seen > 0 && add}
        </>
      }
    >
      {seen ? (
        <div className="flex flex-col gap-8">
          <div className="flex flex-wrap items-center gap-3">
            <SearchField
              label={text.searchIn}
              maxLength={200}
              className="max-sm:w-full"
              value={typed}
              onChange={({ target }) => type(target.value)}
            />
            <div className="w-56 max-w-full max-sm:w-full">
              <SelectField
                hideLabel
                label={text.kind}
                options={[
                  { value: 'all', label: text.everything },
                  ...groups.map((group) => ({ value: group.kind, label: kindOf(group).title })),
                ]}
                value={only ?? 'all'}
                onChange={(kind) => change({ kind: kind === 'all' ? undefined : kind })}
              />
            </div>
            <p role="status" className="text-small text-text-muted">
              {text.items(count(shown), number(count(shown)))}
            </p>
          </div>
          {shown.map((group) => (
            <Items key={group.kind} {...{ category, group, reload }} />
          ))}
          {!shown.length && <Empty icon={FolderSimpleIcon} title={text.noItems} />}
        </div>
      ) : (
        <Empty icon={FolderSimpleIcon} title={text.empty} action={add}>
          {text.emptyText}
        </Empty>
      )}
      {hidden > 0 && (
        <p className="text-small text-text-muted">{text.hidden(hidden, number(hidden))}</p>
      )}
      {adding && (
        <AddItems
          category={{ id, name }}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
    </Page>
  );
}

/** The items of one kind. */
function Items({
  category,
  group,
  reload,
}: {
  category: Category;
  group: Category['groups'][number];
  reload: () => void;
}) {
  const text = useWords(categoryWords);
  const own = useWords(words);
  const { by, someone } = useWords(emailWords);
  const { number } = useLanguage();
  const phone = usePhone();
  const when = useWhen();
  const quickly = useQuickTask();
  const { kind, items, mayEdit } = group;
  const { title, icon } = useKind()(group);

  const lastChange = ({ changedAt, changedBy }: Item) =>
    changedAt && by(when.moment(changedAt, phone), isolate(changedBy ?? someone));
  // Vocator does not keep this for segments, and a plugin does not give it.
  const hasChanges = items.some(({ changedAt }) => changedAt);
  const changeColumn = {
    ...{ id: 'changed', title: text.lastChanged, width: '26%' },
    cell: (item: Item) => <span className="text-text-muted">{lastChange(item)}</span>,
  };
  const remove = (item: Item) =>
    quickly(async () => {
      const path = [category.id, 'items', kind, item.id].map(encodeURIComponent).join('/');
      await api(`/categories/${path}`, { method: 'DELETE' });
      toast({ title: text.removed(isolate(item.name)) });
      reload();
    });
  const menu = (item: Item) =>
    mayEdit && (
      <Menu
        align="end"
        items={[{ label: text.remove, icon: FolderMinusIcon, onSelect: () => void remove(item) }]}
        trigger={(open) => (
          <IconButton {...open} icon={DotsThreeIcon} label={own.moreFor(isolate(item.name))} />
        )}
      />
    );
  const link = ({ to, name }: Item) => (
    <TextLink alone to={to} className="text-[15px] text-text">
      <bdi>{name}</bdi>
    </TextLink>
  );
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h2 className="flex items-center gap-2 text-subheading font-semibold">
        {icon && <Glyph icon={icon} size={20} className="text-text-muted" />}
        {title}
        <span className="text-base font-normal text-text-muted">{number(items.length)}</span>
      </h2>
      {phone ? (
        <List>
          {items.map((item) => (
            <ListItem
              key={item.id}
              title={link(item)}
              detail={<ItemStatus kind={kind} item={item} />}
              after={menu(item)}
            />
          ))}
        </List>
      ) : (
        <Table
          label={title}
          rows={items}
          rowId={({ id }) => id}
          rowLabel={({ name }) => name}
          columns={[
            { ...{ id: 'name', title: text.name, width: '42%' }, cell: link },
            {
              id: 'state',
              title: kind === 'segments' ? text.people : text.state,
              width: hasChanges ? '25%' : '51%',
              cell: (item) => <ItemStatus kind={kind} item={item} />,
            },
            ...(hasChanges ? [changeColumn] : []),
            {
              ...{ id: 'more', title: own.actions, hideTitle: true, width: '7%' },
              cell: menu,
            },
          ]}
        />
      )}
    </section>
  );
}

/** The same as in the list of that kind. */
function ItemStatus({ kind, item: { about = {}, detail, details } }: { kind: string; item: Item }) {
  const { peopleCount } = useWords(segmentWords);
  const { number, language } = useLanguage();
  const { people = 0, status, version = null, changed = false, published = false } = about;
  switch (kind) {
    case 'campaigns':
      return status && <CampaignStatus status={status} />;
    case 'segments':
      return peopleCount(people, number(people));
    case 'emails':
      return <EmailState {...{ version, changed }} />;
    case 'forms':
      return <FormStatus {...{ published, changed }} />;
    case 'pages':
      return <PageStatus {...{ published, changed, isHome: about.isHome ?? false }} />;
    default:
      return details?.[language] ?? detail;
  }
}
