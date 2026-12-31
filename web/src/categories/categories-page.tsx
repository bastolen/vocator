import { FolderSimpleIcon, PlusIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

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
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { isolate } from '../activity-sentence.ts';
import { matches } from '../emails/find.ts';
import { useListAddress } from '../list-address.ts';
import { usePhone } from '../use-phone.ts';
import { words } from '../words.ts';
import { CategoryDialog, CategoryMenu } from './category-menu.tsx';
import { categoryWords } from './words.ts';

interface Row {
  id: string;
  name: string;
  description: string;
  /** How many items this person may see, and how many there are. */
  items: number;
  all: number;
}

export function CategoriesPage() {
  const text = useWords(categoryWords);
  const own = useWords(words);
  const { number } = useLanguage();
  const phone = usePhone();
  const navigate = useNavigate();
  const mayEdit = useUser().may('categories.edit');
  const categories = useApi<Row[]>('/categories');
  const { words: wanted, typed, type } = useListAddress();
  const [making, setMaking] = useState(false);
  const make = mayEdit && (
    <Button icon={PlusIcon} onClick={() => setMaking(true)}>
      {text.newCategory}
    </Button>
  );
  return (
    <Page
      title={own.categories}
      intro={phone ? undefined : text.intro}
      actions={categories.state !== 'empty' && make}
    >
      <Content
        {...categories}
        empty={
          <Empty dot icon={FolderSimpleIcon} title={text.none} action={make}>
            {text.noneText}
          </Empty>
        }
      >
        {(all) => {
          const rows = all.filter(({ name, description }) => matches(wanted, name, description));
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
                <p role="status" className="text-small text-text-muted">
                  {text.found(rows.length, number(rows.length))}
                </p>
              </div>
              {!rows.length ? (
                <Empty icon={FolderSimpleIcon} title={text.notFound}>
                  {text.notFoundText}
                </Empty>
              ) : phone ? (
                <List>
                  {rows.map(({ id, name, items }) => (
                    <ListItem
                      key={id}
                      to={`/categories/${id}`}
                      title={name}
                      detail={text.items(items, number(items))}
                    />
                  ))}
                </List>
              ) : (
                <Table
                  roomy
                  label={own.categories}
                  rows={rows}
                  rowId={({ id }) => id}
                  rowLabel={({ name }) => name}
                  columns={[
                    {
                      ...{ id: 'name', title: text.name, width: '35%' },
                      cell: ({ id, name }) => (
                        <TextLink alone to={`/categories/${id}`} className="text-[15px] text-text">
                          <bdi>{name}</bdi>
                        </TextLink>
                      ),
                    },
                    {
                      ...{ id: 'description', title: text.description, width: '45%' },
                      cell: ({ description }) => (
                        <bdi className="wrap-anywhere text-text-muted">{description}</bdi>
                      ),
                    },
                    {
                      ...{ id: 'items', title: text.itemsTitle, width: '13%' },
                      cell: ({ items }) => number(items),
                    },
                    {
                      ...{ id: 'more', title: own.actions, hideTitle: true, width: '7%' },
                      cell: (category) => (
                        <CategoryMenu
                          category={category}
                          onChanged={categories.reload}
                          onDeleted={categories.reload}
                        />
                      ),
                    },
                  ]}
                />
              )}
            </div>
          );
        }}
      </Content>
      {making && (
        <CategoryDialog
          onClose={() => setMaking(false)}
          onDone={(id, name) => {
            toast({ title: text.made(isolate(name)) });
            void navigate(`/categories/${id}`);
          }}
        />
      )}
    </Page>
  );
}
