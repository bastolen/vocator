/**
 * What the settings of website tracking can be. The screen uses this too, so nothing in here needs the
 * server.
 */

/**
 * `count` adds one to the views of a page, and `follow` also remembers who looks. `off` does nothing at
 * all.
 */
export const trackingModes = ['count', 'off', 'follow'] as const;
export type TrackingMode = (typeof trackingModes)[number];

/** What someone can do on a website besides opening pages. `event` is one that the website sends itself. */
export const eventKinds = ['bottom', 'link', 'download', 'search', 'event'] as const;
export type EventKind = (typeof eventKinds)[number];

/** What the script notices by itself, each with its own setting. */
export const noticed = ['bottom', 'links', 'downloads', 'searches', 'searchWords'] as const;
export type Noticed = (typeof noticed)[number];

/** How much a website can send with an event of its own. */
export const eventLimits = { name: 100, details: 20, value: 500 };

export const limits = {
  /** How many views count in a minute from one IP address. Many people can share one. */
  perAddress: { least: 10, usual: 1200, most: 1_000_000 },
  /** How many views count in a minute from one browser that is followed. */
  perVisitor: { least: 10, usual: 120, most: 1_000_000 },
  /** How many days visits stay. */
  visitDays: { least: 1, usual: 730, most: 3650 },
  /** After how many days without a visit an anonymous visitor goes. */
  visitorDays: { least: 1, usual: 90, most: 3650 },
  /** How many IP addresses and ranges can be left out. */
  ranges: 200,
};

/** Whether a website is in the list, or below one that is. Without a list, none are. */
export const isTracked = (websites: readonly string[], website: string) =>
  websites.some((name) => website === name || website.endsWith(`.${name}`));

/** Where every website and landing page gets the script, and where it sends the views. */
export const scriptPath = '/vo.js';

/** The cookies on a website. Both are only there after the website or the settings asked for it. */
export const cookies = {
  /** The random number of a browser that is followed. */
  visitor: 'vocator_visitor',
  /** What the website said last with `vo('mode', …)`. */
  choice: 'vocator_choice',
};
