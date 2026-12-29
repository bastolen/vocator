import { escape, fieldsIn, type Pieces } from './email-render.ts';
import type { Finished } from './finished-html.ts';
import { unsubscribeLink } from './merge-sources.ts';
import type { Settings } from './settings.ts';
import { sure } from './sure.ts';
import { LineText, withLink, type Line, type LineLanguage } from './unsubscribe-text.ts';
import type { EmailKind } from './unsubscribing.ts';

const ownLines: Record<LineLanguage, string> = {
  en: 'You get this email because you are on our list. [Unsubscribe]',
  nl: 'Je krijgt deze e-mail omdat je op onze lijst staat. [Uitschrijven]',
};
/** What the line says, in each language. */
export function openUnsubscribeLines(
  settings: Settings,
  country: { current: () => Promise<string | undefined> },
) {
  const open = (language: LineLanguage) => {
    const group = settings({
      name: `unsubscribe-line-${language}`,
      settings: {
        text: { env: `UNSUBSCRIBE_LINE_${language.toUpperCase()}`, rule: LineText },
      },
    });
    return { ...group, current: async () => (await group.read())?.text || ownLines[language] };
  };
  const groups = { en: open('en'), nl: open('nl') };
  return {
    groups,
    /** In the language of the contact. Without one, the default country decides. */
    async lineFor(wanted?: string | null): Promise<Line> {
      const isDutch = wanted
        ? /^nl\b/i.test(wanted)
        : ['NL', 'BE'].includes((await country.current()) ?? '');
      const language = isDutch ? 'nl' : 'en';
      return { language, text: await groups[language].current() };
    },
  };
}
export type LineFor = ReturnType<typeof openUnsubscribeLines>['lineFor'];

/** Whether someone put a link to unsubscribe in the email, also in its theme or a pattern. */
const hasLink = ({ html }: Pick<Finished, 'html'>) => fieldsIn(html).includes(unsubscribeLink);

/** Adds a short line with a link to unsubscribe at the bottom. */
export function withLine<Made extends Finished>(finished: Made, { language, text }: Line): Made {
  const [, before = '', link = '', after = ''] = sure(withLink.exec(text));
  const place = { field: unsubscribeLink, fallback: '' };
  const line: Pieces = [
    // With its own colours, because the background of the email can be any colour.
    `<div lang="${language}" style="padding:16px 24px;background:#ffffff;color:#595959;font:13px/20px Arial,sans-serif;text-align:center">${escape(before)}<a style="color:#595959;text-decoration:underline" href="`,
    place,
    `">${escape(link)}</a>${escape(after)}</div>`,
  ];
  return {
    ...finished,
    html: beforeEnd(finished.html, line),
    plain: [...finished.plain, `\n\n---\n\n${text.replace(/[[\]]/g, '')}\n`, place],
  };
}

/** The same for a preview or a test, when this kind of email needs the line. */
export const withLineIfNeeded = async <Made extends Finished & { kind: EmailKind }>(
  made: Made,
  lineFor: LineFor,
) => (needsLine(made) ? withLine(made, await lineFor()) : made);

/** Marketing always has a way to unsubscribe. */
export const needsLine = (made: Finished & { kind: EmailKind }) =>
  made.kind === 'marketing' && !hasLink(made);

/** Puts something at the end of what is in the email. */
export function beforeEnd(html: Pieces, line: Pieces): Pieces {
  const at = html.findLastIndex((piece) => typeof piece === 'string' && piece.includes('</body>'));
  if (at < 0) {
    return [...html, ...line];
  }
  const piece = html[at] as string;
  const cut = piece.lastIndexOf('</body>');
  return [
    ...html.slice(0, at),
    ...[piece.slice(0, cut), ...line, piece.slice(cut)],
    ...html.slice(at + 1),
  ];
}
