import { utmTags, type Content, type Utm } from './email-content.ts';
import { slugOf } from './slug.ts';
import { sure } from './sure.ts';

/** The campaign of an email with this name. A name without Latin letters stays as it is. */
export const campaignOf = (name: string) => slugOf(name) || name.trim();

/** What a new email starts with. A template keeps its own source and medium. */
export const startUtm = (name: string, utm?: Utm): Utm => ({
  ...{ source: 'newsletter', medium: 'email' },
  ...utm,
  campaign: campaignOf(name),
});

/** After another name, the campaign changes too, unless someone wrote their own. */
export function renameCampaign(content: Content, from: string, to: string): Content {
  const { utm } = content;
  if (!utm?.campaign || utm.campaign !== campaignOf(from)) {
    return content;
  }
  return { ...content, utm: { ...utm, campaign: campaignOf(to) } };
}

/** Splits an address in what comes before the UTM tags, the tags, and what comes after them. */
export function splitLink(link: string, utm: Utm) {
  const [, address = '', hash = ''] = sure(link.match(/^([^#]*)(.*)$/s));
  const tags = utmTags.flatMap((tag) => {
    const value = utm[tag]?.trim();
    // A tag that is there already stays as it is.
    return value && !address.includes(`utm_${tag}=`)
      ? [{ name: `utm_${tag}`, value: encodeURIComponent(value) }]
      : [];
  });
  const start = !address.includes('?') ? '?' : /[?&]$/.test(address) ? '' : '&';
  return { address, start: tags.length ? start : '', tags, hash };
}

/** Puts the UTM tags behind a web address. */
export function tagLink(link: string, utm: Utm) {
  const { address, start, tags, hash } = splitLink(link, utm);
  return `${address}${start}${tags.map(({ name, value }) => `${name}=${value}`).join('&')}${hash}`;
}
