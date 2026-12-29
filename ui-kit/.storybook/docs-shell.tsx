import { DocsContainer, type DocsContainerProps } from '@storybook/addon-docs/blocks';
import { useEffect, useState, type PropsWithChildren } from 'react';
import { GLOBALS_UPDATED, SET_GLOBALS } from 'storybook/internal/core-events';

import { showMode } from './mode.ts';
import { dark, light } from './theme.ts';

const device = matchMedia('(prefers-color-scheme: dark)');

/** Makes the pages around the stories light or dark, together with the components. */
export function DocsShell({ children, ...props }: PropsWithChildren<DocsContainerProps>) {
  const isDark = () =>
    (document.documentElement.dataset.mode ?? (device.matches ? 'dark' : 'light')) === 'dark';
  const [on, setOn] = useState(isDark);
  const { channel } = props.context;
  useEffect(() => {
    const changed = ({ globals }: { globals: { mode: string } }) => showMode(globals.mode);
    // A page without a story has nothing else that listens to the toolbar.
    showMode(
      new URLSearchParams(location.search).get('globals')?.match(/mode:(\w+)/)?.[1] ?? 'device',
    );
    channel.on(GLOBALS_UPDATED, changed);
    channel.on(SET_GLOBALS, changed);
    return () => {
      channel.off(GLOBALS_UPDATED, changed);
      channel.off(SET_GLOBALS, changed);
    };
  }, [channel]);
  useEffect(() => {
    const look = () => setOn(isDark());
    const watcher = new MutationObserver(look);
    watcher.observe(document.documentElement, { attributeFilter: ['data-mode'] });
    device.addEventListener('change', look);
    look();
    return () => {
      watcher.disconnect();
      device.removeEventListener('change', look);
    };
  }, []);
  return (
    <DocsContainer {...props} theme={on ? dark : light}>
      {/* The page itself stays English. Only the stories turn around. */}
      <div dir="ltr">{children}</div>
    </DocsContainer>
  );
}
