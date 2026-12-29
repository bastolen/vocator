import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider, Page } from '@vocator/ui-kit';

import type { Block, Content } from '../../../server/src/email-content.ts';
import '../style.css';
import { sure } from '../sure.ts';
import { Editor } from './editor.tsx';

const words =
  'A text that is long enough for a second line in a narrow window, and that nobody covers.';
const blocks: Block[] = Array.from({ length: 14 }, (_, n) => ({
  ...{ id: `block-${n}`, type: 'text' },
  lines: [{ text: [{ type: 'text', text: `${n}. ${words}` }] }],
}));
const user = { may: () => true } as unknown as CurrentUser;

function Screen({ hasMoreBelow }: { hasMoreBelow: boolean }) {
  const [content, setContent] = useState<Content>({
    ...{ format: 3, subject: [], preview: [] },
    blocks,
  } as Content);
  return (
    <div data-app className="flex min-h-screen flex-col">
      <Page compact title="An email">
        <Editor
          content={content}
          onChange={(change) => setContent({ ...content, ...change })}
          problems={[]}
          say={() => ''}
          hasMoreBelow={hasMoreBelow}
        />
        {hasMoreBelow && <p>Below the editor</p>}
      </Page>
    </div>
  );
}

let stop = () => {};
afterEach(() => stop());

async function open(direction: string, hasMoreBelow = false) {
  vi.spyOn(window, 'fetch').mockImplementation(async (path) =>
    Response.json(String(path).endsWith('/pages') ? { pages: [], publicUrl: '' } : []),
  );
  document.documentElement.dir = direction;
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <StrictMode>
      <LanguageProvider>
        <MemoryRouter>
          <UserContext value={user}>
            <Screen hasMoreBelow={hasMoreBelow} />
          </UserContext>
        </MemoryRouter>
      </LanguageProvider>
    </StrictMode>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    document.documentElement.dir = '';
    vi.restoreAllMocks();
  };
  await vi.waitFor(() => expect(document.querySelectorAll('[data-block]')).toHaveLength(14));
}

const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
const find = (selector: string) => sure(document.querySelector<HTMLElement>(selector));

/** How far the bar is from its block. Less than 0 is on top of the text. */
function distance() {
  const bar = find('[data-block] > [role=toolbar]');
  if (bar.style.visibility === 'hidden') {
    return;
  }
  const { top, bottom, left, right } = bar.getBoundingClientRect();
  const block = sure(bar.closest('[data-block]')).getBoundingClientRect();
  expect(left).toBeGreaterThanOrEqual(0);
  expect(right).toBeLessThanOrEqual(innerWidth);
  // Not only the right place, but also nothing that hides it.
  const seen = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
  expect(bar.contains(seen), `the bar shows at ${top}`).toBe(true);
  return Math.round(Math.max(block.top - bottom, top - block.bottom));
}

const sizes = [
  [1280, 720],
  [1024, 560],
  [390, 844],
] as const;
for (const [width, height] of sizes) {
  for (const direction of ['ltr', 'rtl']) {
    test(`the bar of a block never covers its text, ${width} x ${height} ${direction}`, async () => {
      await page.viewport(width, height);
      await open(direction);
      const canvas = sure(find('[data-canvas]').parentElement);
      const fills = width >= 640;
      const scroller = fills ? canvas : sure(document.scrollingElement);
      let shown = 0;
      for (const { id } of blocks) {
        find(`[data-block="${id}"]`).focus();
        find(`[data-block="${id}"]`).scrollIntoView({ block: 'nearest' });
        for (const step of [0, 30, 70, -160]) {
          scroller.scrollTop += step;
          await frame();
          const away = distance();
          if (away === undefined) {
            continue;
          }
          shown++;
          expect(away, `block ${id}, step ${step}`).toBe(8);
        }
      }
      expect(shown).toBeGreaterThan(blocks.length);
      if (!fills) {
        return;
      }
      // Only the panels and the email scroll.
      scrollTo(0, 1000);
      expect(scrollY).toBe(0);
    });
  }
}

test('the page scrolls to what is below the editor', async () => {
  await page.viewport(1280, 720);
  await open('ltr', true);
  const { height } = sure(find('[data-canvas]').parentElement).getBoundingClientRect();
  expect(height).toBeLessThan(innerHeight);
  scrollTo(0, 1000);
  await expect.element(page.getByText('Below the editor')).toBeInViewport({ ratio: 1 });
});

test('a menu stays in a low window, because the page cannot scroll to it', async () => {
  for (const height of [620, 532, 300]) {
    await page.viewport(1024, height);
    await open('ltr');
    for (const { id } of blocks.slice(0, 3)) {
      find(`[data-block="${id}"]`).focus();
      await frame();
      find('[data-block] > [role=toolbar] > button').click();
      await vi.waitFor(() => expect(find('[role=menu]:popover-open')).toBeTruthy());
      await frame();
      const menu = find('[role=menu]:popover-open');
      const { top, bottom } = menu.getBoundingClientRect();
      expect(top).toBeGreaterThanOrEqual(0);
      expect(bottom).toBeLessThanOrEqual(height);
      menu.hidePopover();
    }
    stop();
  }
});
