import { ClockIcon, EnvelopeSimpleIcon, SlidersHorizontalIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { expect } from 'storybook/test';

import { Button, IconTile, List, ListItem, NumberField, SidePanel, Switch } from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';
import { sure } from '../src/components/sure.ts';

/**
 * Lies next to a list or canvas, with what you can add to it or what you selected in it.
 *
 * - Keep the canvas usable while the panel is open.
 * - Changes are saved as you go, so the panel needs no save button.
 * - Put deleting at the bottom, on the left.
 * - With a panel on both sides, what you can add is at the start and what you selected at the end.
 * - With `tabs`, the panel has no title of its own. Use two, with short names. A long one is cut off.
 * - Put them on `bg-surface-strong`, so they stand out in light and dark mode.
 * - On a phone, use a `Dialog` instead, which comes up from the bottom.
 */
const meta = preview.meta({
  title: 'Layout/SidePanel',
  component: SidePanel,
  parameters: { wide: true },
});

export const Examples = meta.story(function Example() {
  return (
    <SidePanel
      title="Wait"
      icon={ClockIcon}
      onClose={() => {}}
      footer={<Button kind="quiet">Delete step</Button>}
    >
      <NumberField label="How long" defaultValue={3} unit="days" />
      <Switch label="Only on working days" on onChange={() => {}} />
    </SidePanel>
  );
});

/** A panel on both sides of a canvas. */
export const BothSides = meta.story(function Example() {
  return (
    <div className="flex flex-wrap items-start gap-5 rounded-float bg-surface-strong p-5">
      <SidePanel title="Add a step" width={220}>
        <List>
          <ListItem before={<IconTile icon={EnvelopeSimpleIcon} size={30} />} title="Email" />
          <ListItem before={<IconTile icon={ClockIcon} size={30} />} title="Wait" />
        </List>
      </SidePanel>
      <div className="h-60 min-w-60 grow rounded-card bg-surface" />
      <SidePanel title="Settings" icon={SlidersHorizontalIcon} width={248}>
        <p className="text-text-muted">Choose a step to see its settings here.</p>
      </SidePanel>
    </div>
  );
});

/** What is in the panel belongs to the open tab. */
export const WithTabs = meta.story(function Example() {
  const [tab, setTab] = useState('campaign');
  return (
    <div className="flex h-72 rounded-float bg-surface-strong p-5">
      <SidePanel
        title="Settings"
        width={248}
        tabs={{
          label: 'Settings for',
          tabs: [
            { id: 'campaign', title: 'Campaign', icon: SlidersHorizontalIcon },
            { id: 'step', title: 'Wait until someone opens it', icon: ClockIcon },
          ],
          value: tab,
          onChange: setTab,
        }}
      >
        {tab === 'step' ? (
          <NumberField label="How long" defaultValue={3} unit="days" />
        ) : (
          <Switch label="Only on working days" on onChange={() => {}} />
        )}
      </SidePanel>
    </div>
  );
});

export const TabsWithKeyboard = WithTabs.extend({
  tags: ['!autodocs'],
  play: async ({ canvas, userEvent }) => {
    const [first, second] = canvas.getAllByRole('tab');
    await userEvent.click(sure(first));
    await userEvent.keyboard(document.dir === 'rtl' ? '{ArrowLeft}' : '{ArrowRight}');
    await expect(second).toHaveFocus();
    await expect(second).toHaveAttribute('aria-selected', 'true');
    await userEvent.tab();
    await expect(canvas.getByRole('spinbutton')).toHaveFocus();
  },
});
