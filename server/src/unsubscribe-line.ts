import { escape, fieldsIn, type Pieces } from './email-render.ts';
import type { Finished } from './finished-html.ts';
import type { Settings } from './settings.ts';
import { sure } from './sure.ts';
import {
  exampleLine,
  LineText,
  splitLine,
  unsubscribeLink,
  type Line,
} from './unsubscribe-text.ts';
import type { EmailKind } from './unsubscribing.ts';

const ownLines = {
  en: exampleLine,
  nl: `Je krijgt deze e-mail omdat je op onze lijst staat. {{${unsubscribeLink}|Uitschrijven}}`,
};

/** What the line says. There is one for all emails. */
export function openUnsubscribeLine(
  settings: Settings,
  country: { current: () => Promise<string | undefined> },
) {
  const group = settings({
    name: 'unsubscribe-line',
    settings: { text: { env: 'UNSUBSCRIBE_LINE', rule: LineText } },
  });
  /** Without a text of an administrator, the default country decides the language. */
  async function currentLine(): Promise<Line> {
    const text = (await group.read())?.text;
    if (text) {
      return { text };
    }
    const language = ['NL', 'BE'].includes((await country.current()) ?? '') ? 'nl' : 'en';
    return { language, text: ownLines[language] };
  }
  return { ...group, currentLine, current: async () => (await currentLine()).text };
}
export type CurrentLine = ReturnType<typeof openUnsubscribeLine>['currentLine'];

/** Whether someone put a link to unsubscribe in the email, also in its theme or a pattern. */
const hasLink = ({ html }: Pick<Finished, 'html'>) => fieldsIn(html).includes(unsubscribeLink);

/** Adds a short line with a link to unsubscribe at the bottom. */
export function withLine<Made extends Finished>(finished: Made, { language, text }: Line): Made {
  const { before, words, after } = sure(splitLine(text));
  const place = { field: unsubscribeLink, fallback: '' };
  const line: Pieces = [
    // With its own colours, because the background of the email can be any colour. In a table, because
    // Outlook on Windows only keeps the space around the words at a cell.
    `<div${language ? ` lang="${language}"` : ''}><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#ffffff" style="padding:16px 24px;background:#ffffff;color:#595959;font:13px/20px Arial,sans-serif;text-align:center">${escape(before)}<a style="color:#595959;text-decoration:underline" href="`,
    place,
    `">${escape(words)}</a>${escape(after)}</td></tr></table></div>`,
  ];
  return {
    ...finished,
    html: beforeEnd(finished.html, line),
    plain: [...finished.plain, `\n\n---\n\n${before}${words}${after}\n`, place],
  };
}

/** The same for a preview or a test, when this kind of email needs the line. */
export const withLineIfNeeded = async <Made extends Finished & { kind: EmailKind }>(
  made: Made,
  currentLine: CurrentLine,
) => (needsLine(made) ? withLine(made, await currentLine()) : made);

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
