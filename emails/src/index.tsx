/** The emails that Vocator itself sends. The ones of a campaign have nothing to do with these. */
import { render, toPlainText } from 'react-email';

import header from './header.png?inline';
import { Layout, type LayoutProps } from './layout.tsx';
import { sure } from './sure.ts';
import { securityWords, words, type SecurityEvent } from './words.ts';

export type { SecurityEvent } from './words.ts';

export interface Email {
  subject: string;
  html: string;
  text: string;
  attachments: { filename: string; path: string; cid: string }[];
}

/** The emails in the language that the browser asks for in its `Accept-Language` header. */
export function emails(acceptLanguage?: string | null) {
  const wanted = acceptLanguage?.split(/[-,;]/)[0]?.toLowerCase() ?? '';
  const language = wanted in words ? wanted : 'en';
  const text = sure(words[language]);

  const make = async (
    subject: string,
    props: Omit<LayoutProps, 'language' | 'words'>,
  ): Promise<Email> => {
    const html = await render(<Layout language={language} words={text} {...props} />);
    return {
      subject,
      html,
      // Without the second copy of the link.
      text: toPlainText(html, { selectors: [{ selector: '.line', format: 'skip' }] }),
      // Part of the email itself, so it also shows when Vocator is not open to everyone.
      attachments: [{ filename: 'vocator.png', path: header, cid: 'header' }],
    };
  };

  return {
    /** For a new password, also when an administrator sends the link. */
    newPassword({ name, link, hours }: { name: string; link: string; hours: number }) {
      const { subject, text: body, ...rest } = text.password;
      const paragraphs = [text.hello(name), body(hours)];
      return make(subject, { ...rest, preview: body(hours), paragraphs, link });
    },

    /** `from` is who invited them. */
    invitation(invited: { name: string; link: string; from: string }) {
      const { name, link, from } = invited;
      const { subject, text: body, next, ...rest } = text.invitation;
      const who = body(from);
      return make(subject(from), {
        ...rest,
        preview: who,
        paragraphs: [text.hello(name), who, next],
        link,
      });
    },

    /** The code for the second step. It is in the subject too, so a phone shows it at once. */
    code({ name, code, minutes }: { name: string; code: string; minutes: number }) {
      const { subject, title, text: body, surprise } = text.code;
      const paragraphs = [text.hello(name), body(minutes)];
      return make(subject(code), { title, surprise, preview: body(minutes), paragraphs, code });
    },

    /** Shows that a mail server works, before someone saves it. */
    test({ name }: { name: string }) {
      const { subject, text: body, next, surprise } = text.test;
      const paragraphs = [text.hello(name), body, next];
      return make(subject, { title: subject, surprise, preview: body, paragraphs });
    },

    /** Asks an administrator to look at a request. The link only opens it, and changes nothing. */
    emailRequest(about: { to: string; name: string; before: string; after: string; link: string }) {
      const { to, name, before, after, link } = about;
      const { subject, title, text: body, next, button, surprise } = text.emailRequest;
      const what = body(name, before, after);
      return make(subject(name), {
        ...{ title, button, surprise: surprise(name), preview: what },
        paragraphs: [text.hello(to), what, next],
        link,
      });
    },

    /** An import that went on in the background is done, or it stopped. */
    importEnd(about: {
      name: string;
      file: string;
      isDone: boolean;
      counts: Record<'added' | 'updated' | 'skipped' | 'duplicates', number>;
      link: string;
    }) {
      const { name, file, isDone, counts, link } = about;
      const { done, stopped, counts: listed, duplicates, goOn, button, surprise } = text.importEnd;
      const shown = (count: number) => count.toLocaleString(language);
      const subject = (isDone ? done : stopped)(file);
      const what = listed(shown(counts.added), shown(counts.updated), shown(counts.skipped));
      return make(subject, {
        ...{ title: subject, button, surprise, preview: what, link },
        paragraphs: [
          text.hello(name),
          what,
          ...(counts.duplicates ? [duplicates(shown(counts.duplicates))] : []),
          ...(isDone ? [] : [goOn]),
        ],
      });
    },

    /** An app that uses the API stops soon. `lastMoment` is on its last day. */
    appEnds(about: {
      name: string;
      app: string;
      lastMoment: Date;
      timeZone: string;
      link: string;
    }) {
      const { name, app, lastMoment, timeZone, link } = about;
      const day = lastMoment.toLocaleDateString(language, { dateStyle: 'long', timeZone });
      const { subject, text: body, next, button, surprise } = text.appEnds;
      const title = subject(app);
      const what = body(app, day);
      return make(title, {
        ...{ title, button, surprise, preview: what, link },
        paragraphs: [text.hello(name), what, next],
      });
    },

    /** Someone sent a form. The answers are only there when the form says so. */
    formSent(about: {
      name: string;
      form: string;
      at: Date;
      timeZone: string;
      answers: { name: string; value: string }[];
      link: string;
    }) {
      const { name, form, at, timeZone, answers, link } = about;
      const when = at.toLocaleString(language, { dateStyle: 'long', timeStyle: 'short', timeZone });
      const { subject, text: body, next, button, surprise } = text.formSent;
      const title = subject(form);
      const what = body(form, when);
      return make(title, {
        ...{ title, button, surprise, preview: what, link, details: answers },
        paragraphs: [text.hello(name), what, next],
      });
    },

    /** A campaign paused by itself, because a step failed for many runs. */
    campaignPaused(about: { name: string; campaign: string; failed: number; link: string }) {
      const { name, campaign, failed, link } = about;
      const { subject, text: body, next, button, surprise } = text.campaignPaused;
      const title = subject(campaign);
      const what = body(failed.toLocaleString(language));
      return make(title, {
        ...{ title, button, surprise, preview: what, link },
        paragraphs: [text.hello(name), what, next],
      });
    },

    /** Too many emails of a broadcast came back, or were marked as spam. */
    broadcastPaused(about: {
      name: string;
      email: string;
      isSpam: boolean;
      sent: number;
      count: number;
      link: string;
    }) {
      const { name, email, isSpam, sent, count, link } = about;
      const { subject, spam, bounces, next, button, surprise } = text.broadcastPaused;
      const shown = (count: number) => count.toLocaleString(language);
      const title = subject(email);
      const what = (isSpam ? spam : bounces)(shown(count), shown(sent));
      return make(title, {
        ...{ title, button, surprise, preview: what, link },
        paragraphs: [text.hello(name), what, next],
      });
    },

    /** A step of a campaign tells someone about a contact. Without a user, there is no link. */
    campaignMessage(about: {
      name?: string;
      contact: string;
      campaign: string;
      message: string;
      link?: string;
    }) {
      const { name, contact, campaign, message, link } = about;
      const { subject, text: body, someone, button, surprise } = text.campaignMessage;
      const who = contact || someone;
      const title = subject(who, campaign);
      const lines = message.split(/\n+/).filter((line) => line.trim());
      return make(title, {
        ...{ title, button, surprise, preview: lines[0] ?? body(who, campaign), link },
        paragraphs: [...(name ? [text.hello(name)] : []), ...lines, body(who, campaign)],
      });
    },

    /** From a campaign, about an entry that looks like spam. */
    spamMessage(about: {
      name?: string;
      form: string;
      campaign: string;
      message: string;
      link?: string;
    }) {
      const { name, form, campaign, message, link } = about;
      const { subject, text: body, button } = text.spamMessage;
      const title = subject(form, campaign);
      const lines = message.split(/\n+/).filter((line) => line.trim());
      return make(title, {
        ...{ title, button, surprise: text.campaignMessage.surprise, link },
        preview: lines[0] ?? body(form),
        paragraphs: [...(name ? [text.hello(name)] : []), ...lines, body(form)],
      });
    },

    /** Something about signing in changed. `link` goes to the page where people can look at it. */
    security(about: { name: string; event: SecurityEvent; address?: string; link: string }) {
      const { name, event, address, link } = about;
      const { subject, text: body } = securityWords(language, event);
      const { button, surprise, from } = text.security;
      const paragraphs = [text.hello(name), body, ...(address ? [from(address)] : [])];
      return make(subject, { title: subject, button, surprise, preview: body, paragraphs, link });
    },
  };
}
