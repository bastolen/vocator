import { PlusIcon, UsersThreeIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { expect, fn } from 'storybook/test';

import { Button, Content, Empty, List, ListItem, Segmented, Stack } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

const segments = [
  { id: '1', name: 'Newsletter readers', people: '4,210 people' },
  { id: '2', name: 'Took a course before', people: '1,204 people' },
];

/**
 * Goes around every list and every form that has to be loaded. It shows that something is loading,
 * empty, failed or not allowed, so that all of Vocator does this the same way.
 *
 * - In a plugin, `<Content {...useApi(path)}>` is all it takes. `useApi` is in the plugin kit.
 * - Keep the title and the buttons of the screen outside it. They are there from the start.
 * - Set `kind` to `form` around a form, so that loading already looks like one.
 * - Always give a list an `empty` of its own, with a button that makes the first one.
 * - Leave out `problem`, unless you can say something that helps more than "Check your connection".
 * - With `offline` it says that Vocator cannot be reached. `useApi` does that when Vocator does not answer.
 * - Someone who may not see a list gets `no-access`. `useApi` does that when the API answers with 403.
 *
 * **With the keyboard and a screen reader**
 *
 * - Loading and failing are read aloud.
 * - After "Try again" the keyboard waits here, so the next Tab goes to what was loaded.
 */
const meta = preview.meta({
  title: 'Feedback/Content',
  component: Content,
});

type State = 'loading' | 'failed' | 'no-access' | 'empty' | 'ready';

export const Examples = meta.story(function Example() {
  const [state, setState] = useState<State>('ready');
  return (
    <Stack gap="large">
      <Segmented
        label="What happens"
        value={state}
        onChange={setState}
        options={[
          { value: 'loading', label: 'Loading' },
          { value: 'failed', label: 'Failed' },
          { value: 'no-access', label: 'No access' },
          { value: 'empty', label: 'Empty' },
          { value: 'ready', label: 'Ready' },
        ]}
      />
      <Content
        state={state}
        data={segments}
        onRetry={() => setState('ready')}
        empty={
          <Empty
            icon={UsersThreeIcon}
            title="No segments yet"
            action={<Button icon={PlusIcon}>New segment</Button>}
          >
            A segment is a group of people that fills itself.
          </Empty>
        }
      >
        {(segments) => (
          <List>
            {segments.map(({ id, name, people }) => (
              <ListItem key={id} title={name} detail={people} />
            ))}
          </List>
        )}
      </Content>
    </Stack>
  );
});

export const Loading = meta.story(() => (
  <Content state="loading" kind="form">
    {() => null}
  </Content>
));

export const Failed = meta.story(() => (
  <Content state="failed" onRetry={() => {}}>
    {() => null}
  </Content>
));

export const Offline = meta.story(() => (
  <Content state="failed" offline onRetry={() => {}}>
    {() => null}
  </Content>
));

export const NoAccess = meta.story(() => <Content state="no-access">{() => null}</Content>);

const retry = fn();

export const TryAgain = meta.story({
  tags: ['!autodocs'],
  render: function Example() {
    const [state, setState] = useState<'failed' | 'ready'>('failed');
    return (
      <Content
        state={state}
        onRetry={() => {
          retry();
          setState('ready');
        }}
      >
        {() => <Button>Open</Button>}
      </Content>
    );
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(retry).toHaveBeenCalled();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Open' })).toHaveFocus();
  },
});
