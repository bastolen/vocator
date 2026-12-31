import { FileIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api, CategoryField, useApi, useCategoryFilter, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Empty,
  Field,
  Form,
  List,
  ListItem,
  Page,
  useWords,
} from '@vocator/ui-kit';

import { words } from './words.ts';

const base = '/plugins/test-plugin/things';
/** The id of the plugin, and the key of `addCategoryKind`. */
const kind = 'test-plugin:things';

/** A list with the filter for categories, and the field for each item. */
export function Things() {
  const text = useWords(words);
  const mayEdit = useUser().may('test-plugin.edit');
  const things = useApi<{ id: string; name: string }[]>(base);
  const { field, shown, loading, matches, tags, reload } = useCategoryFilter(kind);
  const [open, setOpen] = useState<string>();
  const [name, setName] = useState('');
  const change = async (path: string, init: Parameters<typeof api>[1]) => {
    await api(base + path, init);
    things.reload();
    reload();
  };
  const show = (id: string) => {
    setOpen(open === id ? undefined : id);
    reload();
  };
  return (
    <Page title={text.things} intro={text.thingsIntro}>
      {mayEdit && (
        <Form
          action={async () => {
            await change('', { json: { name } });
            setName('');
          }}
        >
          <Field
            required
            label={text.newThing}
            value={name}
            onChange={({ target }) => setName(target.value)}
          />
          <Button>{text.newThing}</Button>
        </Form>
      )}
      {field}
      <Content
        {...things}
        {...(loading && { state: 'loading' })}
        empty={<Empty dot icon={FileIcon} title={text.noThings} />}
      >
        {(things) => (
          <List>
            {things
              .filter(({ id }) => matches(id))
              .map(({ id, name }) => (
                <ListItem
                  key={id}
                  title={name}
                  detail={
                    open === id ? <CategoryField hideLabel {...{ kind, id }} /> : shown && tags(id)
                  }
                  after={
                    mayEdit && (
                      <>
                        <Button
                          kind="quiet"
                          size="small"
                          aria-expanded={open === id}
                          aria-label={text.categoriesOf(name)}
                          onClick={() => show(id)}
                        >
                          {text.categories}
                        </Button>
                        <Button
                          kind="quiet"
                          size="small"
                          aria-label={text.copyThing(name)}
                          onClick={() => change(`/${id}/copy`, { json: {} })}
                        >
                          {text.copy}
                        </Button>
                        <Button
                          kind="quiet"
                          size="small"
                          aria-label={text.deleteThing(name)}
                          onClick={() => change(`/${id}`, { method: 'DELETE' })}
                        >
                          {text.remove}
                        </Button>
                      </>
                    )
                  }
                />
              ))}
          </List>
        )}
      </Content>
    </Page>
  );
}
