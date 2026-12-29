import { z } from 'zod';

import {
  Block,
  fewSelectors,
  findBlockProblems,
  manySelectors,
  patternLimits,
  patternsIn,
  Words,
  type KnownFields,
  type Problem,
} from './email-content.ts';
import { EmailStyle, pageWidth } from './email-style.ts';
import { slugOf } from './slug.ts';
import { sure } from './sure.ts';

/**
 * What a landing page is made of. Its blocks and its look are the same as those of an email, see
 * email-content.ts, and page-render.ts makes them into HTML of its own. It is stored as JSON with the
 * number of this format. The editor uses this too, so nothing in here needs the server.
 */

/** The languages to choose from. A screen reader needs it to say the words well. */
export const pageLanguages = [
  ...['en', 'nl', 'de', 'fr', 'es', 'it', 'pt', 'da', 'sv', 'nb', 'fi', 'is', 'pl', 'cs', 'sk'],
  ...['hu', 'ro', 'bg', 'hr', 'sl', 'sr', 'el', 'tr', 'et', 'lv', 'lt', 'uk', 'ru', 'fy', 'ga'],
  ...['cy', 'ca', 'eu', 'ar', 'he', 'fa', 'ur', 'hi', 'bn', 'id', 'vi', 'th', 'zh', 'ja', 'ko'],
] as const;
export type PageLanguage = (typeof pageLanguages)[number];

/** Which way someone reads a page, by its language. */
export const directionOf = (language: string) =>
  ['ar', 'he', 'fa', 'ur'].includes(language) ? 'rtl' : 'ltr';

const PageStyle = EmailStyle.extend({
  width: z.int().min(pageWidth.least).max(pageWidth.most).optional(),
});

export const PageContent = z
  .object({
    format: z.literal(1),
    /** In the tab of a browser and in search engines. */
    title: Words(200),
    /** What search engines and social media can show below the title. */
    description: Words(500),
    /** The picture for social media, from the library. */
    picture: z.uuid().toLowerCase().optional(),
    language: z.enum(pageLanguages),
    /** Asks search engines not to show it. */
    hidden: z.literal(true).optional(),
    /** Leaves the script of website tracking out. */
    untracked: z.literal(true).optional(),
    /** Leaves the tag manager of the settings out. */
    untagged: z.literal(true).optional(),
    /** The id of a theme. Without it, a page has the look of Vocator itself. */
    theme: z.uuid().optional(),
    style: PageStyle.optional(),
    blocks: z.array(Block).max(1000),
  })
  .refine(({ blocks }) => patternsIn(blocks).length <= patternLimits.inEmail, {
    path: ['blocks'],
    message: `More than ${patternLimits.inEmail} synced patterns`,
  })
  .refine(fewSelectors, manySelectors);
export type PageContent = z.infer<typeof PageContent>;

export const newPage = (title: string, language: PageLanguage): PageContent => ({
  ...{ format: 1, title, description: '', language },
  blocks: [
    { id: crypto.randomUUID(), type: 'heading', level: 1, text: [] },
    { id: crypto.randomUUID(), type: 'text', lines: [{ text: [] }] },
  ],
});

/** How long the address of a page can be. */
export const mostAddress = 200;

/**
 * The first parts of an address that Vocator uses itself, now or later. `setup` is not one of them:
 * after the first account that is an address like any other, and only then someone can make pages.
 */
export const reservedAddresses = [
  ...['auth', 'api', 'assets', 'media'],
  ...['r', 'e', 'v', 'unsubscribe', 'preferences', 'webhooks'],
];

/** What is wrong with the address of a page. A slash puts it below another name. */
export function addressProblem(
  address: string,
): 'address-letters' | 'address-reserved' | undefined {
  if (address.length > mostAddress || !/^[a-z0-9]+(?:[-/][a-z0-9]+)*$/.test(address)) {
    return 'address-letters';
  }
  return reservedAddresses.includes(sure(address.split('/', 1)[0]))
    ? 'address-reserved'
    : undefined;
}

/** An address that fits a name: `Café & bar` becomes `cafe-bar`. */
export function addressFrom(name: string) {
  const address = slugOf(name);
  if (!address) {
    return 'page';
  }
  return addressProblem(address) ? `page-${address}` : address;
}

/**
 * What has to change before this can be published. A draft may be unfinished. `known` are the merge
 * tags that a page can fill in.
 */
export const findPageProblems = ({ title, blocks }: PageContent, known: KnownFields): Problem[] => [
  ...(title.trim() ? [] : [{ at: 'title', problem: 'empty' as const }]),
  ...findBlockProblems(blocks, known),
];
