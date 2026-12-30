import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, server, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import '../style.css';
import { sure } from '../sure.ts';
import { ContactSegments } from './contact-segments.tsx';

const contact = { id: 'anna', firstName: 'Anna', lastName: null, email: null, externalId: '1' };
const at = new Date().toISOString();
const its = Array.from({ length: 30 }, (_, n) => ({
  ...{ id: `s${n}`, name: `Segment ${n}`, joinedAt: at as string | null },
  ...{ included: null as boolean | null, chosenAt: null, chosenBy: null as string | null },
  chosenByApp: null as string | null,
}));
its.push({
  ...sure(its[0]),
  id: 'gone',
  name: 'Pottery',
  joinedAt: null,
  included: false,
});
Object.assign(sure(its.at(-1)), { chosenAt: at, chosenBy: 'Lotte' });
its.push({ ...sure(its[0]), id: 'app', name: 'Open day', included: true });
Object.assign(sure(its.at(-1)), { chosenAt: at, chosenByApp: 'Website' });
let sent: unknown[];
let stop = () => {};
afterEach(() => stop());

function open(may = (_: string) => true) {
  sent = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (url, options) => {
    if (options?.method === 'POST') {
      sent.push(JSON.parse(options.body as string));
    }
    return Response.json(String(url).includes('/of/') ? its : []);
  });
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <UserContext value={{ may } as unknown as CurrentUser}>
          <ContactSegments contact={contact} onChanged={() => {}} />
        </UserContext>
      </MemoryRouter>
    </LanguageProvider>,
  );
  stop = () => {
    root.unmount();
    place.remove();
    vi.restoreAllMocks();
  };
}
const tag = (name: string) => page.getByRole('button', { name, exact: true });

test('many segments start short, and each one says when and why', async () => {
  open();
  await expect.element(tag('Segment 11')).toBeVisible();
  await expect.element(tag('Segment 12')).not.toBeInTheDocument();
  await page.getByRole('button', { name: 'Show all 31' }).click();
  await expect.element(tag('Segment 29')).toBeVisible();
  await expect.element(tag('Segment 3')).toHaveAccessibleDescription(/^Added by the rules/);
  await expect.element(tag('Pottery')).toHaveAccessibleDescription(/^Removed by Lotte/);
  await expect.element(tag('Open day')).toHaveAccessibleDescription(/^Added by the app Website/);
});

// Safari only goes to a button with Option.
const tab = server.browser === 'webkit' ? '{Alt>}{Tab}{/Alt}' : '{Tab}';

test('with the keyboard, someone goes out of a segment', async () => {
  open();
  await expect.element(tag('Segment 0')).toBeVisible();
  await userEvent.keyboard(`${tab}{Enter}`);
  const panel = page.getByRole('dialog', { name: 'Segment 0' });
  await expect.element(panel.getByRole('link')).toHaveAttribute('href', '/segments/s0');
  await userEvent.keyboard(`${tab}${tab}{Enter}`);
  await vi.waitFor(() => expect(sent).toEqual([{ contactId: 'anna', choice: 'out' }]));
});

test('someone who can only look has no buttons to change it', async () => {
  open((right) => right !== 'segments.edit');
  await tag('Segment 0').click();
  await expect.element(page.getByRole('link', { name: 'Go to this segment' })).toBeVisible();
  await expect.element(page.getByText('Remove from the segment')).not.toBeInTheDocument();
});
