import { z } from 'zod';

import { normalRange } from './addresses.ts';
import { FormWebsites } from './form-websites.ts';
import type { Settings } from './settings.ts';
import { limits, trackingModes } from './tracking-place.ts';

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

export const trackingRules = {
  on: z.enum(['on', 'off'], 'has to be on or off'),
  websites: FormWebsites,
  ownViews: FormWebsites,
  mode: z.enum(trackingModes, `has to be ${trackingModes.join(' or ')}`),
  ignored: Ranges,
  perAddress: numberFrom(limits.perAddress),
  perVisitor: numberFrom(limits.perVisitor),
  visitDays: numberFrom(limits.visitDays),
  visitorDays: numberFrom(limits.visitorDays),
};

/** What counts, with what is there without a setting. */
export interface Tracking {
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
  /** After how many days without a visit an anonymous visitor goes. */
  visitorDays: number;
}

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
  };

  async function read(): Promise<Tracking> {
    const [on, websites, ownViews, mode, ignored, ...numbers] = await Promise.all([
      ...[groups.on.read(), groups.websites.read(), groups.ownViews.read()],
      ...[groups.mode.read(), groups.ignored.read(), groups.perAddress.read()],
      ...[groups.perVisitor.read(), groups.visitDays.read(), groups.visitorDays.read()],
    ] as const);
    const [perAddress, perVisitor, visitDays, visitorDays] = numbers;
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

  return { groups, read, current, forget: () => void (latest = undefined) };
}
export type TrackingSettings = ReturnType<typeof openTracking>;
