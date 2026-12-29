import { randomBytes } from 'node:crypto';

import { sql } from 'kysely';

import { readDevice } from '../../devices.ts';
import { pick, random, type Tool } from '../tool.ts';

const website = 'ateliernoord.example';
const pages = [
  ['/', 'Atelier Noord'],
  ['/courses', 'Courses'],
  ['/courses/pottery', 'Pottery for beginners'],
  ['/courses/screen-printing', 'Screen printing'],
  ['/open-day', 'Open day'],
  ['/contact', 'Contact'],
] as const;
const events = [
  { kind: 'bottom', name: '' },
  { kind: 'link', name: 'instagram.com/ateliernoord' },
  { kind: 'download', name: `${website}/files/spring-brochure.pdf` },
  { kind: 'search', name: 'pottery wheel' },
  {
    kind: 'event',
    name: 'added to cart',
    details: { product: 'Clay starter set', price: '34.50' },
  },
] as const;
/** An empty one came by itself. */
const sources = ['google.com', 'duckduckgo.com', 'instagram.com', '', ''];
const campaigns = [{ utm_source: 'newsletter', utm_campaign: 'spring-courses' }, {}, {}];
const agents = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0',
  'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1',
];

export default {
  title: 'Website visits',
  description: 'Visits of contacts who agreed to it, with pages, events and devices.',
  order: 7,
  count: 50,
  async add(db, count) {
    const contacts = await db
      .selectFrom('contacts')
      .select(['id', 'createdAt'])
      .orderBy(sql`random()`)
      .limit(count)
      .execute();
    const now = Date.now();
    for (const { id: contactId, createdAt } of contacts) {
      const days = Math.min(now - createdAt.getTime(), 80 * 86_400_000);
      const userAgent = pick(agents);
      const times = Array.from({ length: 1 + random(4) }, () => now - random(days));
      const visits = times.toSorted((one, other) => one - other).map((time) => new Date(time));
      const [first = new Date(), last = first] = [visits[0], visits.at(-1)];
      const { id: browserId } = await db
        .insertInto('websiteBrowsers')
        .values({
          ...{ contactId, codeHash: randomBytes(32), website, agreedOn: website },
          ...{ agreedAt: first, createdAt: first, lastViewAt: last },
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await db
        .insertInto('contactEvents')
        .values({ contactId, kind: 'visitor.agreed', at: first, details: { website } })
        .execute();
      for (const at of visits) {
        const { id: deviceId } = await db
          .insertInto('contactDevices')
          .values({
            ...{ contactId, at, userAgent, ...readDevice(userAgent) },
            ...{ languages: 'nl-NL,nl;q=0.9,en;q=0.8', shortAddress: '203.0.113.0' },
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        const opened = Array.from({ length: 1 + random(6) }, (_, n) => ({
          page: pick(pages),
          at: new Date(Math.min(now, at.getTime() + n * 70_000)),
        }));
        const { id: visitId } = await db
          .insertInto('websiteVisits')
          .values({
            ...{ contactId, browserId, deviceId, website },
            ...{ startedAt: at, lastViewAt: opened.at(-1)?.at ?? at },
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await db
          .insertInto('websiteVisitPages')
          .values(
            opened.map(({ page: [address, title], at }, n) => ({
              ...{ visitId, address, title, at },
              ...(n === 0 && { source: pick(sources) || null, utm: { ...pick(campaigns) } }),
            })),
          )
          .execute();
        const [{ page: [address] = ['/'], at: openedAt = at } = {}] = opened.slice(-1);
        await db
          .insertInto('websiteVisitEvents')
          .values({ visitId, address, at: new Date(openedAt.getTime() + 20_000), ...pick(events) })
          .execute();
        const details = { website, visit: visitId, device: deviceId };
        await db
          .insertInto('contactEvents')
          // After the line that they agreed.
          .values({ contactId, kind: 'visitor.visited', at: new Date(at.getTime() + 1), details })
          .execute();
      }
    }
    return contacts.length;
  },
} satisfies Tool;
