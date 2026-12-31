import { z } from 'zod';

import { normalRange } from './addresses.ts';
import { FormWebsites } from './form-websites.ts';
import type { Settings } from './settings.ts';
import { limits, trackingModes, type Noticed } from './tracking-place.ts';

/** Throws with a code for the screen when one of them is wrong. */
export const readRanges = (text: string) => [
  ...new Set(
    text
      .split(/[\n,]/)
      .filter((typed) => typed.trim())
      .map((typed) => normalRange(typed.trim())),
  ),
];

/** IP addresses and ranges with a comma or a new line between them. */
const Ranges = z.string().transform((text, context) => {
  let ranges: string[] = [];
  try {
    ranges = readRanges(text);
  } catch {
    context.addIssue({
      code: 'custom',
      message: 'has to be IP addresses or ranges, such as 192.0.2.1 or 192.0.2.0/24',
    });
  }
  if (ranges.length > limits.ranges) {
    context.addIssue({ code: 'custom', message: `can have at most ${limits.ranges} IP addresses` });
  }
  return ranges;
});

const numberFrom = ({ least, most }: { least: number; most: number }) =>
  z
    .string()
    .trim()
    .refine(
      (text) => /^\d{1,7}$/.test(text) && Number(text) >= least && Number(text) <= most,
      `has to be a number from ${least} to ${most}`,
    )
    .transform(Number);

const OnOff = z.enum(['on', 'off'], 'has to be on or off');

export const trackingRules = {
  on: OnOff,
  websites: FormWebsites,
  ownViews: FormWebsites,
  mode: z.enum(trackingModes, `has to be ${trackingModes.join(' or ')}`),
  ignored: Ranges,
  perAddress: numberFrom(limits.perAddress),
  perVisitor: numberFrom(limits.perVisitor),
  visitDays: numberFrom(limits.visitDays),
  visitorDays: numberFrom(limits.visitorDays),
  bottom: OnOff,
  links: OnOff,
  downloads: OnOff,
  searches: OnOff,
  searchWords: OnOff,
};

/** What counts, with what is there without a setting. */
export interface Tracking extends Record<Noticed, boolean> {
  on: boolean;
  /** The websites that may send views. Without any, none may. */
  websites: string[];
  /** Those of them that send every view themselves, so the script does not. */
  ownViews: string[];
  /** What the script does until the website says something else. */
  mode: (typeof trackingModes)[number];
  /** The IP addresses whose views do not count, such as those of an office. */
  ignored: string[];
  /** How many views count in a minute from one IP address. */
  perAddress: number;
  /** How many count in a minute from one browser that is followed. */
  perVisitor: number;
  /** How many days visits stay. */
  visitDays: number;
  /** After how many days without a visit an anonymous contact goes. */
  visitorDays: number;
}

/** What the server of a website signs with. */
const Key = z
  .string()
  .trim()
  .regex(/^\S{32,200}$/, 'has to be 32 to 200 characters without spaces');

/** For so long a copy of Vocator does not look whether another one changed something. */
const keepFor = 2000;

/** The settings of website tracking. Each can be in .env without the others. */
export function openTracking(settings: Settings) {
  const groups = {
    on: settings({
      name: 'tracking.on',
      settings: { value: { env: 'TRACKING', rule: trackingRules.on } },
    }),
    websites: settings({
      name: 'tracking.websites',
      settings: { value: { env: 'TRACKING_WEBSITES', rule: trackingRules.websites } },
    }),
    ownViews: settings({
      name: 'tracking.own-views',
      settings: { value: { env: 'TRACKING_OWN_VIEWS', rule: trackingRules.ownViews } },
    }),
    mode: settings({
      name: 'tracking.mode',
      settings: { value: { env: 'TRACKING_MODE', rule: trackingRules.mode } },
    }),
    ignored: settings({
      name: 'tracking.ignored',
      settings: { value: { env: 'TRACKING_IGNORED_ADDRESSES', rule: trackingRules.ignored } },
    }),
    perAddress: settings({
      name: 'tracking.per-address',
      settings: { value: { env: 'TRACKING_PER_ADDRESS', rule: trackingRules.perAddress } },
    }),
    perVisitor: settings({
      name: 'tracking.per-visitor',
      settings: { value: { env: 'TRACKING_PER_VISITOR', rule: trackingRules.perVisitor } },
    }),
    visitDays: settings({
      name: 'tracking.visit-days',
      settings: { value: { env: 'TRACKING_VISIT_DAYS', rule: trackingRules.visitDays } },
    }),
    visitorDays: settings({
      name: 'tracking.visitor-days',
      settings: { value: { env: 'TRACKING_VISITOR_DAYS', rule: trackingRules.visitorDays } },
    }),
    bottom: settings({
      name: 'tracking.bottom',
      settings: { value: { env: 'TRACKING_BOTTOM', rule: trackingRules.bottom } },
    }),
    links: settings({
      name: 'tracking.links',
      settings: { value: { env: 'TRACKING_LINKS', rule: trackingRules.links } },
    }),
    downloads: settings({
      name: 'tracking.downloads',
      settings: { value: { env: 'TRACKING_DOWNLOADS', rule: trackingRules.downloads } },
    }),
    searches: settings({
      name: 'tracking.searches',
      settings: { value: { env: 'TRACKING_SEARCHES', rule: trackingRules.searches } },
    }),
    searchWords: settings({
      name: 'tracking.search-words',
      settings: { value: { env: 'TRACKING_SEARCH_WORDS', rule: trackingRules.searchWords } },
    }),
  };

  /** Apart from the others, because it never goes to a browser again. */
  const key = settings({
    name: 'tracking.key',
    settings: { value: { env: 'TRACKING_KEY', rule: Key, secret: true } },
  });

  async function read(): Promise<Tracking> {
    const [on, websites, ownViews, mode, ignored, ...numbers] = await Promise.all([
      ...[groups.on.read(), groups.websites.read(), groups.ownViews.read()],
      ...[groups.mode.read(), groups.ignored.read(), groups.perAddress.read()],
      ...[groups.perVisitor.read(), groups.visitDays.read(), groups.visitorDays.read()],
    ] as const);
    const [perAddress, perVisitor, visitDays, visitorDays] = numbers;
    const [bottom, links, downloads, searches, searchWords] = await Promise.all([
      ...[groups.bottom.read(), groups.links.read(), groups.downloads.read()],
      ...[groups.searches.read(), groups.searchWords.read()],
    ] as const);
    return {
      on: on?.value === 'on',
      websites: websites?.value ?? [],
      ownViews: ownViews?.value ?? [],
      mode: mode?.value ?? 'count',
      ignored: ignored?.value ?? [],
      perAddress: perAddress?.value ?? limits.perAddress.usual,
      perVisitor: perVisitor?.value ?? limits.perVisitor.usual,
      visitDays: visitDays?.value ?? limits.visitDays.usual,
      visitorDays: visitorDays?.value ?? limits.visitorDays.usual,
      bottom: bottom?.value !== 'off',
      links: links?.value !== 'off',
      downloads: downloads?.value !== 'off',
      searches: searches?.value !== 'off',
      // People can type something personal there.
      searchWords: searchWords?.value === 'on',
    };
  }

  let latest: { at: number; found: Promise<Tracking> } | undefined;
  /** Every view needs all of them, so they stay in memory for a moment. */
  function current() {
    if (!latest || performance.now() - latest.at > keepFor) {
      const mine = { at: performance.now(), found: read() };
      latest = mine;
      mine.found.catch(() => {
        if (latest === mine) {
          latest = undefined;
        }
      });
    }
    return latest.found;
  }

  return { groups, key, read, current, forget: () => void (latest = undefined) };
}
export type TrackingSettings = ReturnType<typeof openTracking>;
