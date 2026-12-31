import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import { UserContext, type CurrentUser } from '@vocator/plugin-kit/screen';
import { LanguageProvider } from '@vocator/ui-kit';

import type { Cause } from '../../../server/src/segment-uses.ts';
import '../style.css';
import { sure } from '../sure.ts';
import { ContactTimeline } from './timeline.tsx';

let stop = () => {};
afterEach(() => stop());

const counts = {
  all: 9,
  people: 1,
  notes: 2,
  changes: 3,
  segments: 4,
  scores: 2,
  campaigns: 1,
  emails: 2,
  forms: 1,
  visits: 1,
  plugins: 0,
};

const course = { on: 'entry:course', kind: 'text', title: 'Course', titles: {}, options: [] };
const choices = {
  emails: [{ id: 'hello', name: 'Your brochure', published: true }],
  forms: [{ id: 'f', name: 'Brochure', published: true, fields: [], subjects: [course] }],
  ...{ contact: [], starts: [], timeZone: 'UTC' },
};

const city = {
  ...{ on: 'contact:city', kind: 'text', title: 'City', titles: {}, options: [] },
  sensitive: false,
};

function open(events: object[]) {
  vi.spyOn(window, 'fetch').mockImplementation(async (url) =>
    Response.json(
      String(url).endsWith('/campaigns/choices')
        ? choices
        : String(url).endsWith('/campaigns/about')
          ? { subjects: [city], tags: [], owners: [], segments: [] }
          : String(url).includes('/events')
            ? { events, more: false, counts }
            : String(url).includes('/emails/')
              ? { ...{ name: 'Welcome', version: 2, to: 'anna@example.com' }, ...sentBefore }
              : [],
    ),
  );
  const place = document.body.appendChild(document.createElement('div'));
  const root = createRoot(place);
  root.render(
    <LanguageProvider>
      <MemoryRouter>
        <UserContext value={{ may: () => true } as unknown as CurrentUser}>
          <ContactTimeline contact={{ id: 'anna' } as never} />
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

const sentBefore = { at: '2026-05-17T12:00:00Z', subject: 'Hi Anna', hides: false };

let last = 0;
const event = (more: object) => ({
  ...{ id: `event-${++last}`, at: new Date().toISOString(), userName: null, details: {} },
  ...{ note: null, changedAt: null, mayEdit: false, mayDelete: false },
  ...more,
});
const button = (name: string | RegExp) => page.getByRole('button', { name });

/** The names are isolated, for languages from right to left. */
const plain = () => sure(document.body.textContent).replace(/[\u2068\u2069]/g, '');

test.each<[string, Cause, string | null, string]>([
  ['joined', 'rules', null, 'Fits the rules'],
  ['left', 'rules', null, 'No longer fits the rules'],
  ['joined', 'user', 'Lotte Vermeer', 'By Lotte Vermeer'],
  ['left', 'user', 'Lotte Vermeer', 'By Lotte Vermeer'],
  ['left', 'merge', 'Lotte Vermeer', 'By Lotte VermeerBy merging contacts'],
  ['joined', 'import', null, 'Import students.csv'],
])('says in a few words why someone %s a segment (%s)', async (move, cause, userName, words) => {
  const details = {
    ...{ segmentId: 's', segment: 'Course', cause },
    ...(cause === 'import' && { import: { id: 'i', name: 'students.csv' } }),
  };
  open([event({ kind: `segment.${move}`, userName, details })]);
  const title = move === 'joined' ? 'Joined the segment' : 'Left the segment';
  await expect.element(page.getByText(new RegExp(`^${title}`))).toBeVisible();
  expect(plain()).toContain(`${title} Course`);
  expect(plain()).toContain(words);
});

test('segments of the same moment are one item, with all their names', async () => {
  const move = (segment: string, kind = 'segment.joined') =>
    event({ kind, details: { segmentId: segment, segment, cause: 'rules' } });
  open([move('Course'), move('Utrecht'), move('No course yet', 'segment.left'), move('Evening')]);
  await expect.element(page.getByText('Joined 3 segments')).toBeVisible();
  for (const name of ['Course', 'Utrecht', 'Evening']) {
    await expect.element(page.getByText(name, { exact: true })).toBeVisible();
  }
  expect(plain()).toContain('Left the segment No course yet');
  expect(document.querySelectorAll('ol > li')).toHaveLength(2);
});

test('says which details changed, and shows the values after opening', async () => {
  const main = { phone: ['1', '2'], email: [null, 'anna@example.com'] };
  open([event({ kind: 'contact.changed', userName: 'Lotte Vermeer', details: { main } })]);
  await expect.element(page.getByText('2 details changed')).toBeVisible();
  expect(plain()).toContain('Phone, Email');
  expect(plain()).not.toContain('anna@example.com');
  const show = button('Show changes');
  await expect.element(show).toHaveAttribute('aria-expanded', 'false');
  (show.element() as HTMLElement).focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(button('Hide changes')).toHaveFocus();
  await expect.element(page.getByText('anna@example.com')).toBeVisible();
  expect(plain()).toContain('Was 1');
  expect(plain()).toContain('Was empty');
});

test('opens and closes everything at once, also a long note', async () => {
  open([
    event({ kind: 'note', note: 'Long '.repeat(100), userName: 'Lotte Vermeer' }),
    event({ kind: 'contact.changed', details: { main: { phone: ['1', '2'] } } }),
  ]);
  await button('Open all').click();
  await expect.element(button('Show less')).toBeVisible();
  await expect.element(button('Hide changes')).toBeVisible();
  await expect.element(page.getByText('Everything is open')).toBeInTheDocument();
  await button('Close all').click();
  await expect.element(button('Show the whole text')).toBeVisible();
  await expect.element(button('Show changes')).toBeVisible();
});

test('says in words which tags were added and removed', async () => {
  const details = { addedTags: ['Student'], removedTags: ['Newsletter'], bulk: 50_135 };
  open([event({ kind: 'contact.changed', userName: 'Lotte Vermeer', details })]);
  await expect.element(page.getByText('Tags changed')).toBeVisible();
  await expect.element(page.getByText('Student added')).toBeInTheDocument();
  await expect.element(page.getByText('Newsletter removed')).toBeInTheDocument();
  await expect.element(page.getByText('Changed 50,135 contacts at once')).toBeVisible();
  expect(button('Open all').query()).toBeNull();
});

test('an old event without a cause says so, and the filter has counts', async () => {
  open([event({ kind: 'contact.added' })]);
  await expect.element(page.getByText('Added to contacts')).toBeVisible();
  await expect.element(page.getByText('Not recorded')).toBeVisible();
  await button(/^Show:/).click();
  await expect
    .element(page.getByRole('menuitemradio', { name: 'Done by people (1)' }))
    .toBeVisible();
});

test('names the app that did something with the API', async () => {
  const app = { id: 'a', name: 'Webshop' };
  const match = { by: 'email' };
  open([
    event({ kind: 'note', note: 'Order 7001', details: { app } }),
    event({ kind: 'contact.changed', details: { app, match, addedTags: ['New'] } }),
  ]);
  await expect.element(page.getByText('Matched by the email address')).toBeVisible();
  expect(plain().match(/App Webshop/g)).toHaveLength(2);
  expect(plain()).not.toContain('Not recorded');
});

test('a form shows the answers, what changed, and a link to the entry', async () => {
  const answers = [
    {
      name: 'email',
      title: 'Your email',
      type: 'email',
      value: 'anna@example.com',
      notKept: false,
    },
    { name: 'site', title: 'Website', type: 'url', value: 'https://spam.example', notKept: false },
    { name: 'health', title: 'Health', type: 'text', value: null, notKept: false },
  ];
  const form = { id: 'f', name: 'Open day', entry: 'e' };
  const details = { form, main: { firstName: ['Ana', 'Anna'] } };
  open([
    event({ kind: 'form.sent', details, answers }),
    event({ kind: 'contact.added', details: { form: { name: 'Open day' } } }),
  ]);
  await expect.element(page.getByText('1 detail changed')).toBeVisible();
  expect(plain()).toContain('Sent the form Open day');
  expect(plain()).toContain('Form Open day');
  const link = page.getByRole('link', { name: 'Form entry' });
  await expect.element(link).toHaveAttribute('href', '/forms/f/entries/e');
  await userEvent.click(button('Show answers').first());
  await expect.element(page.getByText('https://spam.example')).toBeVisible();
  await expect.element(page.getByText('Changed in this contact')).toBeVisible();
  expect(plain()).toContain('HealthHidden');
  // What a visitor wrote is never a link.
  expect(document.querySelectorAll('a')).toHaveLength(1);
});

test('a form that came through the API also names the app', async () => {
  const details = {
    form: { id: 'f', name: 'Open day', entry: 'e' },
    app: { id: 'a', name: 'Website' },
  };
  open([event({ kind: 'form.sent', details })]);
  await expect.element(page.getByRole('link', { name: 'Form entry' })).toBeVisible();
  expect(plain()).toContain('App Website');
});

test('says how it went with an email, and shows what someone got', async () => {
  const email = { id: 'e', name: 'Welcome', version: 2, sent: 's' };
  open([
    event({ kind: 'email.sent', userName: 'Lotte Vermeer', details: { email } }),
    event({ kind: 'email.waiting', details: { email, problem: 'limit' } }),
    event({ kind: 'email.unclear', details: { email: { name: 'Offer' }, problem: 'timeout' } }),
    event({
      kind: 'email.held',
      details: { email, held: { text: 'Is on holiday' }, plugin: 'Holidays' },
    }),
    event({
      kind: 'email.failed',
      details: { email, problem: 'address', plugin: 'Webshop', why: 'Order 1024' },
    }),
  ]);
  await expect.element(page.getByText('By Lotte Vermeer')).toBeVisible();
  for (const words of [
    ...['Email Welcome sent', 'Email Welcome not sent yet', 'Vocator tries again.'],
    ...['Not clear whether email Offer is sent', 'nobody gets it twice', 'Email Welcome held back'],
    ...['Is on holiday', 'Holidays', 'Email Welcome not sent', 'Webshop', 'Order 1024'],
  ]) {
    expect(plain()).toContain(words);
  }
  // Without the ID, this person may not see it.
  expect(button(/^View email/).elements()).toHaveLength(1);
  await button(/^View email .Welcome/).click();
  await expect.element(page.getByText('Hi Anna')).toBeVisible();
  const frame = page.getByTitle(/The email .*Welcome/).element();
  expect(frame.getAttribute('src')).toBe('/auth/api/contacts/anna/emails/s/html');
});

test('a click says which link, and a program that checks links is no person', async () => {
  const email = { id: 'e', name: 'News', version: 1, sent: 's' };
  const link = 'https://school.example/{{contact:first_name}}';
  open([
    event({ kind: 'email.clicked', details: { email, automatic: 3 } }),
    event({ kind: 'email.clicked', details: { email, click: { id: 'c', link } } }),
    event({ kind: 'email.opened', details: { email } }),
  ]);
  await expect.element(page.getByText(link)).toBeVisible();
  expect(plain()).toContain('Links in email News checked automatically');
  expect(plain()).toContain('3 clicks of a program, such as a virus scanner. They do not count.');
  expect(plain()).toContain('Email News opened');
  expect(plain().match(/The contact/g)).toHaveLength(2);
  expect(plain()).not.toContain('Not recorded');
});

test('a click on a link with a merge tag also says which address opened', async () => {
  const email = { id: 'e', name: 'News', version: 1, sent: 's' };
  const link = '{{contact:site|https://example.com}}/offer';
  const opened = 'https://shop.example/offer';
  open([event({ kind: 'email.clicked', details: { email, click: { id: 'c', link } }, opened })]);
  await expect.element(page.getByText(link)).toBeVisible();
  expect(plain()).toContain(`Opened ${opened}`);
});

test('a run of a campaign folds open, with which path it took and why', async () => {
  const rules = { match: 'all', rules: [{ on: 'entry:course', is: 'is', value: 'Pottery' }] };
  const split = {
    ...{ id: 'split', type: 'split', name: 'Pottery?' },
    settings: { paths: [{ id: 'yes', rules }] },
    paths: [
      { id: 'yes', steps: [] },
      { id: 'else', steps: [] },
    ],
  };
  const at = '2026-12-02T10:00:00Z';
  const email = { id: 'email', type: 'email', settings: { email: 'hello' } };
  open([
    event({
      kind: 'campaign.started',
      details: {
        campaign: { id: 'c', name: 'Follow-up', run: 'r' },
        form: { id: 'f', name: 'Brochure', entry: 'e' },
      },
      run: {
        ...{ campaign: 'c', version: 1, form: 'f', endedAt: at, reason: 'end' },
        ...{ failed: false, isAtEnd: false },
        steps: [
          { at, step: split, path: 'yes' },
          { at, step: email, status: 'failed', problem: 'no-address' },
        ],
      },
    }),
  ]);
  await expect.element(page.getByText(/Started the campaign/)).toBeVisible();
  expect(plain()).toContain('Went through the whole campaign');
  await button(/Show steps/).click();
  await vi.waitFor(() => expect(plain()).toContain('Took the path Yes: Course is Pottery'));
  expect(plain()).toContain('Your brochure');
  expect(plain()).toContain('The contact had no email address.');
});

test('says who took someone out of a campaign', async () => {
  const campaign = { id: 'c', name: 'Follow-up' };
  open([event({ kind: 'campaign.taken-out', userName: 'Noor Bakker', details: { campaign } })]);
  await expect.element(page.getByText(/Taken out of the campaign .*Follow-up/)).toBeVisible();
  expect(plain()).toContain('Noor Bakker');
});

test('an email that came back says why, with the answer of the other server', async () => {
  const email = { id: 'e', name: 'News', version: 1, sent: 's' };
  open([
    event({
      kind: 'contact.unsubscribed',
      details: { email, cause: 'bounce', bounce: { reason: 'full' } },
    }),
    event({
      kind: 'email.bounced',
      details: {
        email,
        bounce: { reason: 'no-mailbox', permanent: true, answer: '550 5.1.1 gone' },
      },
    }),
    event({ kind: 'email.spam', details: { email } }),
    event({ kind: 'contact.subscribed', details: { reason: 'new-address' } }),
  ]);
  await expect.element(page.getByText('This address does not exist.')).toBeVisible();
  for (const words of [
    ...['Email News did not arrive', 'The mail service', 'The mailbox is full.'],
    'By Vocator, after the email News',
    ...['Marked email News as spam', 'The contact', 'There is a new email address'],
  ]) {
    expect(plain()).toContain(words);
  }
  expect(plain()).not.toContain('550');
  await userEvent.click(button('Show the answer').first());
  await expect.element(page.getByText('550 5.1.1 gone')).toBeVisible();
});

test('a run says which rule ended it early, unless that gives something away', async () => {
  const at = '2026-12-02T10:00:00Z';
  const exit = { match: 'all', rules: [{ on: 'contact:city', is: 'is', value: 'Utrecht' }] };
  const run = (more: object) =>
    event({
      kind: 'campaign.started',
      details: { campaign: { id: 'c', name: 'Follow-up', run: 'r' } },
      run: {
        ...{ campaign: 'c', version: 1, endedAt: at, reason: 'exit' },
        ...{ failed: false, isAtEnd: false, steps: [], ...more },
      },
    });
  open([run({ exit })]);
  await vi.waitFor(() => expect(plain()).toContain('Left early, by a rule of the campaign'));
  await button(/Show steps/).click();
  await vi.waitFor(() => expect(plain()).toMatch(/Left early: City is .?Utrecht/));
  expect(plain()).not.toContain('No step was done yet');
  stop();
  open([run({ exitHidden: true })]);
  await button(/Show steps/).click();
  await vi.waitFor(() => expect(plain()).toContain('You cannot see which rule'));
});

test('says on which website someone agreed to being followed, and withdrew it', async () => {
  const details = { website: 'example.com' };
  open([
    event({ kind: 'visitor.withdrew', details }),
    event({ kind: 'visitor.agreed', details }),
    event({ kind: 'contact.added', details }),
  ]);
  await expect.element(page.getByText(/^Agreed to being followed on/)).toBeVisible();
  await expect.element(page.getByText(/^Does not want to be followed any more on/)).toBeVisible();
  await expect.element(page.getByText(/^Visited/)).toBeVisible();
});

test('shows a visit with its pages, where it began and the device', async () => {
  const at = '2027-01-14T09:30:00.000Z';
  open([
    event({
      ...{ kind: 'visitor.visited', details: { website: 'example.com' } },
      visit: {
        ...{ count: 51, source: 'google.com', utm: { utm_campaign: 'spring' } },
        pages: [{ at, address: '/courses', title: 'Courses' }],
        events: [
          { at, kind: 'bottom', name: '', details: {} },
          { at, kind: 'download', name: 'example.com/brochure.pdf', details: {} },
          { at, kind: 'search', name: '', details: {} },
          { at, kind: 'event', name: 'added to cart', details: { product: 'Mug', price: '9' } },
        ],
        eventCount: 5,
      },
      device: {
        ...{ kind: 'phone', browser: 'Safari', system: 'iOS', address: '203.0.113.0' },
        languages: 'nl-NL,en;q=0.5,"><b>',
      },
    }),
  ]);
  await expect.element(page.getByText(/^Visited .*example\.com.*, 51 pages$/)).toBeVisible();
  await expect.element(page.getByText(/^Campaign link/).first()).toBeVisible();
  await expect.element(page.getByText(/^Came from/)).toBeVisible();
  await page.getByRole('button', { name: /^Show visit/ }).click();
  await expect.element(page.getByText('/courses')).toBeVisible();
  await expect.element(page.getByText('Scrolled to the bottom')).toBeVisible();
  await expect.element(page.getByText(/^Downloaded .*brochure\.pdf/)).toBeVisible();
  await expect.element(page.getByText('Searched on the website')).toBeVisible();
  await expect.element(page.getByText('added to cart')).toBeVisible();
  await expect.element(page.getByText('product: Mug, price: 9')).toBeVisible();
  await expect.element(page.getByText('1 more event')).toBeVisible();
  await expect.element(page.getByText('50 more pages')).toBeVisible();
  await expect.element(page.getByText('utm_campaign=spring')).toBeVisible();
  await expect.element(page.getByText('203.0.113.0')).toBeVisible();
  await expect.element(page.getByText('Anonymized IP address')).toBeVisible();
  expect(plain()).toContain('Phone');
  expect(plain()).toContain('Safari');
  expect(plain()).toContain('Dutch');
});

test('shows the device of an opened email', async () => {
  const device = {
    kind: 'computer',
    browser: 'Firefox',
    system: 'Windows',
    languages: '',
  } as const;
  open([event({ kind: 'email.opened', details: { email: { name: 'Welcome' } }, device })]);
  await page.getByRole('button', { name: /^Show device/ }).click();
  expect(plain()).toContain('Firefox');
  expect(plain()).not.toContain('IP address');
});

test('says when an email arrived, and which service told about an open', async () => {
  const email = { id: 'e', name: 'News', version: 1, sent: 's' };
  const at = '2027-01-12T10:30:00.000Z';
  open([
    event({
      ...{ kind: 'email.opened', at },
      details: { email, reportedBy: { title: 'Mailjet' } },
    }),
    event({ kind: 'email.sent', at, arrivedAt: '2027-01-12T10:32:00.000Z', details: { email } }),
    event({ kind: 'email.sent', at, arrivedAt: '2027-01-14T10:32:00.000Z', details: { email } }),
  ]);
  await expect.element(page.getByText(/^Arrived at \d+:32/)).toBeVisible();
  await expect.element(page.getByText(/^Arrived on January 14, 2027/)).toBeVisible();
  expect(plain()).toContain('Reported by Mailjet');
});

test('says how someone was recognized', async () => {
  const website = 'example.com';
  open([
    event({
      ...{ kind: 'visitor.recognized' },
      details: { website, form: { id: 'f', name: 'Brochure', entry: 'e' } },
    }),
    event({ kind: 'visitor.recognized', details: { website, email: { name: 'Welcome' } } }),
  ]);
  await expect.element(page.getByText(/^Recognized on/).first()).toBeVisible();
  expect(plain()).toContain('Brochure');
  expect(plain()).toMatch(/Link in the email .*Welcome/);
});

test('says that an anonymous contact became part of this one, with what came along', async () => {
  const details = { wasAnonymous: true, main: { phone: [null, '010 123'] } };
  open([
    event({ kind: 'contact.merged', details: { ...details, form: { name: 'Brochure' } } }),
    event({ kind: 'visitor.recognized', details: { ...details, website: 'school.example' } }),
  ]);
  await expect.element(page.getByText('Merged with an anonymous contact')).toBeVisible();
  await expect.element(page.getByText(/Recognized on/)).toBeVisible();
  expect(plain()).toContain('What an anonymous contact had is now here.');
  await button('Show changes').first().click();
  await expect.element(page.getByText('010 123')).toBeVisible();
});

test('a change of a score says what, who and why, and points can be on any line', async () => {
  const score = { id: 'one', title: 'Donor' };
  open([
    event({
      ...{ kind: 'score.level', userName: 'Lotte Vermeer' },
      details: { score, level: ['Medium', 'High'], why: 'Gave at the market' },
    }),
    event({
      ...{ kind: 'score.changed', userName: 'Lotte Vermeer' },
      details: { score, points: [{ title: 'Donor', add: 15 }], why: 'Gave at the market' },
    }),
    event({ kind: 'score.level', details: { score, level: ['Low', 'Medium'], because: 'levels' } }),
    event({
      kind: 'score.level',
      details: { score, level: ['Low', 'Medium'], website: 'school.example' },
    }),
    event({
      kind: 'score.level',
      details: { score, level: ['Low', 'Medium'], email: { name: 'Open day', sent: 'one' } },
    }),
    event({ kind: 'score.left-out', userName: 'Lotte Vermeer' }),
    event({
      ...{ kind: 'note', userName: 'Lotte Vermeer', note: 'Called' },
      details: { points: [{ title: 'Engagement', set: 40 }] },
    }),
  ]);
  await expect.element(page.getByText('Left out of scores')).toBeVisible();
  const all = plain();
  expect(all).toContain('Donor went from Medium to High');
  expect(all).toContain('Score Donor changed');
  expect(all).toContain('+15 Donor');
  expect(all).toContain('Gave at the market');
  expect(all).toContain('The levels of the score changed');
  expect(all).toContain('Engagement set to 40');
  expect(all).toContain('Visited school.example');
  expect(all).toMatch(/email Open day/i);
  expect(all).not.toContain('Not recorded');
});
