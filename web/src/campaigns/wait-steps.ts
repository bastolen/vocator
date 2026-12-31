import type {
  CampaignStep,
  Did,
  ResponseSettings,
  UntilSettings,
} from '../../../server/src/campaign-content.ts';
import { websiteField } from '../../../server/src/email-content.ts';
import type { OwnTools } from './context.ts';
import { period } from './timing.ts';
import { waitWords } from './wait-words.ts';

/** What the steps "Split on an email" and "Wait until" say on the canvas. */

const isolate = (name: string) => `\u2068${name}\u2069`;
const wordsOf = (language: string) => (language === 'nl' ? waitWords.nl : waitWords.en);
const nameIn = (list: { id: string; name: string }[], id?: string) =>
  list.find((one) => one.id === id)?.name;

/** The steps with an email, by the name that they have on the canvas. */
export function namesOfEmails(steps: CampaignStep[], emails: { id: string; name: string }[]) {
  const seen = new Map<string, number>();
  return steps.flatMap(({ id, type, name: own, settings }) => {
    const name = type === 'email' && (own?.trim() || nameIn(emails, settings.email as string));
    if (!name) {
      return [];
    }
    // The same email can be in a campaign twice.
    const place = (seen.get(name) ?? 0) + 1;
    seen.set(name, place);
    return [{ id, name: place > 1 ? `${name} (${place})` : name }];
  });
}

/** The links in an email are often on the same website, so what comes after its name says more. */
export function shortLink(link: string) {
  const website = websiteField(link);
  // The default address is not where most people go.
  const address = website ? `{{${website.field}}}${website.rest}` : link;
  const whole = address.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  const at = website ? 0 : whole.search(/[/?#]/);
  const short = at > 0 ? whole.slice(at) : whole;
  return short.length > 40 ? `${short.slice(0, 39)}…` : short;
}

/** `/` alone is the first page, so that one stays. */
const shortPage = (page: string) => {
  const address = page.trim().replace(/^https?:\/\/(www\.)?/i, '');
  return address.length > 40 ? `${address.slice(0, 39)}…` : address;
};

/** How long someone waits, such as "At most 2 weeks". */
export const sayLimit = (
  { amount, unit }: UntilSettings,
  at: { language: string; locale: string },
) => (amount ? wordsOf(at.language).atMost(period(at, amount, unit)) : undefined);

export function responseNames(
  { paths, elseName }: ResponseSettings,
  language: string,
  everyoneElse: string,
) {
  const text = wordsOf(language).paths;
  return [
    ...paths.map(
      ({ name, did, link }) =>
        name?.trim() ||
        (did !== 'link' ? text[did] : link ? text.link(isolate(shortLink(link))) : text.clicked),
    ),
    elseName?.trim() || everyoneElse,
  ];
}

export const emailOf = ({ step }: { step?: string }, { sent }: OwnTools) => nameIn(sent, step);

/** Nothing while someone still has to choose. */
export function sayUntil(settings: UntilSettings, tools: OwnTools): string | undefined {
  const text = wordsOf(tools.language);
  switch (settings.for) {
    case 'email': {
      const email = emailOf(settings, tools);
      if (!email) {
        return;
      }
      return settings.did === 'link'
        ? text.on.link(isolate(email), isolate(shortLink(settings.link ?? '…')))
        : text.on[settings.did](isolate(email));
    }
    case 'form': {
      const form = nameIn(tools.forms, settings.form);
      return form && text.sent(isolate(form));
    }
    case 'segment': {
      const segment = nameIn(tools.segments, settings.segment);
      return segment && text.inSegment(isolate(segment));
    }
    case 'page':
      return settings.page.trim()
        ? text.visits[settings.is](isolate(shortPage(settings.page)))
        : undefined;
    case 'event': {
      const did = text.does[settings.event];
      return settings.is === 'any'
        ? did
        : settings.text.trim()
          ? text.doesWith[settings.is](did, isolate(shortPage(settings.text)))
          : undefined;
    }
    case 'contact':
      return settings.rules.rules.length ? text.fits : undefined;
    case 'plugin':
      return nameIn(tools.happenings, settings.start);
  }
}

/** Whether its name is that of an email or a form, so it does not say what the step does. */
export const isAboutOther = (type: string) => type === 'response' || type === 'until';

const hasLink = ({ did, link }: Did) => did !== 'link' || Boolean(link);

/** Whether everything was chosen, so what is wrong after that shows right away. */
export function isWaitChosen({ type, settings }: Pick<CampaignStep, 'type' | 'settings'>) {
  if (type === 'response') {
    const { step, paths } = settings as unknown as ResponseSettings;
    return Boolean(step && paths.every(hasLink));
  }
  if (type !== 'until') {
    return false;
  }
  const until = settings as unknown as UntilSettings;
  const isSameChosen =
    !('same' in until) || !until.same?.some(({ value, as }) => !value || as.endsWith(':'));
  switch (until.for) {
    case 'email':
      return Boolean(until.step && hasLink(until));
    case 'form':
      return Boolean(until.form && isSameChosen);
    case 'segment':
      return Boolean(until.segment);
    case 'page':
      return Boolean(until.page.trim());
    case 'event':
      return until.is === 'any' || Boolean(until.text.trim());
    case 'contact':
      return until.rules.rules.length > 0;
    case 'plugin':
      return Boolean(until.start && isSameChosen);
  }
}
