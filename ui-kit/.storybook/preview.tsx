import addonA11y from '@storybook/addon-a11y';
import addonDocs from '@storybook/addon-docs';
import { definePreview } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router';

import { LanguageProvider, languages, Toasts, type Direction } from '@vocator/ui-kit';

import { DocsPage } from './docs-page.tsx';
import { DocsShell } from './docs-shell.tsx';
import { showMode } from './mode.ts';
import './preview.css';

/** What the toolbar changes. */
export interface Look {
  mode: 'device' | 'light' | 'dark';
  surface: 'white' | 'wine';
  language: string;
  direction: Direction;
}

declare global {
  /** Set by the tests. */
  // eslint-disable-next-line vars-on-top -- Only `var` adds something to `globalThis`.
  var testLook: Partial<Look> | undefined;
}

export default definePreview({
  addons: [addonDocs(), addonA11y()],
  tags: ['autodocs'],
  globalTypes: {
    mode: {
      description: 'Light or dark',
      toolbar: {
        icon: 'mirror',
        dynamicTitle: true,
        items: [
          { value: 'device', title: 'Like my device' },
          { value: 'light', title: 'Light' },
          { value: 'dark', title: 'Dark' },
        ],
      },
    },
    surface: {
      description: 'What the component stands on',
      toolbar: {
        icon: 'paintbrush',
        dynamicTitle: true,
        items: [
          { value: 'white', title: 'On white' },
          { value: 'wine', title: 'On wine' },
        ],
      },
    },
    language: {
      description: 'The language of the components',
      toolbar: {
        icon: 'globe',
        dynamicTitle: true,
        items: languages.map(({ id, name }) => ({ value: id, title: name })),
      },
    },
    direction: {
      description: 'Which way people read',
      toolbar: {
        icon: 'transfer',
        dynamicTitle: true,
        items: [
          { value: 'ltr', title: 'Left to right' },
          { value: 'rtl', title: 'Right to left' },
        ],
      },
    },
  },
  initialGlobals: { mode: 'device', surface: 'white', language: 'en', direction: 'ltr' },
  parameters: {
    // Every story is also a test, and fails when it is hard to use for someone.
    a11y: {
      test: 'error',
      // Part of WCAG 2.2 AA, but not checked unless you ask for it.
      config: { rules: [{ id: 'target-size', enabled: true }] },
    },
    backgrounds: { disable: true },
    docs: { page: DocsPage, container: DocsShell },
    // The decorator below makes the space around a story.
    layout: 'fullscreen',
  },
  decorators: [
    (Story, { globals, parameters, viewMode }) => {
      const { mode, surface, language, direction } = { ...globals, ...globalThis.testLook } as Look;
      showMode(mode);
      return (
        <LanguageProvider language={language} direction={direction}>
          <MemoryRouter>
            <div
              dir={direction}
              data-surface={surface}
              className={[
                parameters.wide ? '' : 'p-6 max-sm:p-4',
                viewMode === 'docs' ? '' : 'min-h-screen',
              ].join(' ')}
            >
              <Story />
            </div>
            {viewMode !== 'docs' && <Toasts />}
          </MemoryRouter>
        </LanguageProvider>
      );
    },
  ],
});
