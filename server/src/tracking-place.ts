/**
 * What the settings of website tracking can be. The screen uses this too, so nothing in here needs the
 * server.
 */

/** `count` adds one to the views of a page. `off` does nothing at all. */
export const trackingModes = ['count', 'off'] as const;
export type TrackingMode = (typeof trackingModes)[number];

export const limits = {
  /** How many views count in a minute from one IP address. Many people can share one. */
  perAddress: { least: 10, usual: 1200, most: 1_000_000 },
  /** How many IP addresses and ranges can be left out. */
  ranges: 200,
};

/** Whether a website is in the list, or below one that is. Without a list, none are. */
export const isTracked = (websites: readonly string[], website: string) =>
  websites.some((name) => website === name || website.endsWith(`.${name}`));

/** Where every website and landing page gets the script, and where it sends the views. */
export const scriptPath = '/vo.js';
