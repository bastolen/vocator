import { useState } from 'react';
import { expect, waitFor } from 'storybook/test';

import { Tabs } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';
import { sure } from '../src/components/sure.ts';

/**
 * Parts of one thing, such as a contact's activity, details and emails.
 *
 * - The first tab is what most people come for.
 * - Use nouns of one or two words. Add a `count` only when it helps to choose.
 * - When people make the tabs themselves, use `more`. The tabs that do not fit then go into a menu.
 * - In a form, give each tab its `errors`, so people find what they have to change.
 *
 * **With the keyboard and a screen reader**
 *
 * - Tab goes to the chosen tab and then to what belongs to it. The arrow keys, Home and End go to another tab.
 */
const meta = preview.meta({
  title: 'Navigation/Tabs',
  component: Tabs,
});

export const Examples = meta.story(function Example() {
  const [tab, setTab] = useState('activity');
  return (
    <Tabs
      label="About Sanne"
      value={tab}
      onChange={setTab}
      tabs={[
        { id: 'activity', title: 'Activity' },
        { id: 'campaigns', title: 'Campaigns', count: 3 },
        { id: 'details', title: 'Details' },
      ]}
    >
      What belongs to “{tab}” goes here.
    </Tabs>
  );
});

export const ArrowKeys = Examples.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const forward = document.dir === 'rtl' ? '{ArrowLeft}' : '{ArrowRight}';
    const tabs = canvas.getAllByRole('tab');
    await userEvent.click(sure(tabs[0]));
    await userEvent.keyboard(forward);
    await expect(tabs[1]).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(sure(tabs.at(-1)));
    await userEvent.keyboard(forward);
    await expect(tabs[0]).toHaveAttribute('aria-selected', 'true');
  },
});

const groups = [
  'Details',
  'Course details',
  'Billing',
  'Delivery',
  'Preferences',
  'Emergency contact',
];

/** The tabs that do not fit are in a menu. The chosen tab always has a place. */
export const More = meta.story(function Example() {
  const [tab, setTab] = useState('Details');
  return (
    <div className="w-[420px] max-w-full">
      <Tabs
        more
        label="Details of Sanne"
        value={tab}
        onChange={setTab}
        tabs={groups.map((title) => ({
          id: title,
          title,
          errors: title === 'Billing' ? 2 : title === 'Preferences' ? 1 : 0,
        }))}
      >
        What belongs to “{tab}” goes here.
      </Tabs>
    </div>
  );
});

export const ChooseFromMore = More.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const before = canvas.getAllByRole('tab').length;
    await expect(before).toBeLessThan(groups.length);
    const more = canvas.getByRole('button');
    // It says how much there is to change in the tabs that are not visible.
    await expect(more).toHaveTextContent('1');
    await userEvent.click(more);
    await userEvent.click(await canvas.findByRole('menuitem', { name: 'Emergency contact' }));
    const chosen = await canvas.findByRole('tab', { name: 'Emergency contact' });
    await expect(chosen).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(chosen).toHaveFocus());
    await expect(canvas.getByRole('tabpanel')).toHaveTextContent('Emergency contact');
  },
});
