import { setTimeout as wait } from 'node:timers/promises';

import express, { Router, type Request, type Response } from 'express';
import type { Kysely } from 'kysely';
import { z } from 'zod';

import type { Database, PluginContext } from '@vocator/plugin-kit/server';

import { fieldsOf, readAnswers, readSent, type ReadAnswers, type Sent } from './form-answers.ts';
import {
  directionOf,
  picturesIn,
  languageOf as languageOfForm,
  questionsIn,
  type FormContent,
} from './form-content.ts';
import type { FormCounts } from './form-counts.ts';
import { openFields, type EntryWork } from './form-entries.ts';
import {
  drawDone,
  drawForm,
  drawGone,
  drawLeaving,
  embedScript,
  formHeaders,
  stylesOf,
  type Drawing,
  type Picture,
} from './form-page.ts';
import { frameAncestors, isAllowed } from './form-place.ts';
import type { PluginQuestions } from './form-questions.ts';
import { vocatorLook } from './form-style.ts';
import { findSpam, secondsSince, type SpamChecks, type Visits } from './form-visits.ts';
import type { PageSite } from './page-site.ts';
import { isPerson } from './page-views.ts';
import { mediaPath } from './pictures.ts';
import { sure } from './sure.ts';
import { formLookOf } from './themes.ts';

interface Options {
  db: Kysely<Database>;
  visits: Visits;
  counts: FormCounts;
  questions: PluginQuestions;
  /** Which ones may show the forms. Without any, that is every website. */
  websites: () => Promise<string[]>;
  spamChecks: SpamChecks;
  work: EntryWork;
  /** The browser that sends the form, when Vocator follows it. */
  findBrowser: (request: Request, given?: string) => Promise<string | undefined>;
  /** Vocator itself may always show a form, also on its landing pages. */
  pageSite: PageSite;
}

/**
 * Forms for visitors, at `/e/forms`. Websites show them in a frame,
 * with a script, or with HTML of their own. Everyone can open them, without a
 * cookie, so they never show anything that Vocator knows about someone.
 */
export function publicFormsRouter(options: Options) {
  const { db, visits, counts, questions, spamChecks, websites, work, pageSite } = options;
  const { findBrowser } = options;
  const router = Router();

  async function find(request: Request<{ id: string }>) {
    const { data: id } = z.uuid().safeParse(request.params.id);
    if (!id) {
      return;
    }
    const form = await db
      .selectFrom('forms')
      .select(['id', 'name', 'published', 'publishedLook', 'ownHtml'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!form?.published) {
      return;
    }
    const { published, publishedLook, ...more } = form;
    return { ...more, published, look: publishedLook ?? vocatorLook };
  }
  type Form = NonNullable<Awaited<ReturnType<typeof find>>>;

  /** Nobody waits for this. Express also comes here for HEAD, which shows nothing. */
  const wasSeen = (form: Form, request: Request) => {
    if (isPerson(request)) {
      void counts.add(form.id, { seen: 1 });
    }
  };

  /** `more` is what someone sent. Without it, they get an empty form. */
  async function show(
    form: Form,
    request: Request,
    visit: { token: string; puzzle: string },
    sent: Sent,
    more?: { errors?: Map<string, string>; failed?: boolean },
  ) {
    const { id, published: content, look } = form;
    return draw(db, {
      ...{ content, look, action: `/e/forms/${id}`, ...visit, plugins: questions, sent },
      ...{ isSent: more !== undefined, language: languageOf(request), ...more },
    });
  }

  const mayShow = async (origin?: string) =>
    (await pageSite.isOwn(origin)) || isAllowed(await websites(), origin);

  /** What websites load. It is the same for all forms, and knows which one from the website. */
  router.get('/form.js', (_request, response) => {
    response.set({
      'Cache-Control': 'public, max-age=300',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    });
    response.type('js').send(embedScript);
  });

  // Any website may ask. Whether it gets the form is up to the list in the settings, and there is never
  // something about a person in the answer.
  router.use('/forms/:id', (request, response, next) => {
    response.set('Access-Control-Allow-Origin', '*');
    if (request.method !== 'OPTIONS') {
      return next();
    }
    response.set({
      'Access-Control-Allow-Methods': 'GET, POST',
      'Access-Control-Allow-Headers': 'Vocator-Form',
      'Access-Control-Max-Age': '7200',
    });
    response.status(204).end();
  });

  /** The form for the script. Mistakes are for whoever makes the website, so they are in English. */
  router.get('/forms/:id/script', async (request, response) => {
    const form = await find(request);
    response.set('Cache-Control', 'no-store');
    if (!form) {
      return void response.status(404).json({ error: 'This form is not published.' });
    }
    // The preview of a landing page has no address of its own, and saves nothing.
    const preview = request.get('Vocator-Form') === 'preview' || undefined;
    // A page of Vocator itself does not send an origin with this.
    const from = originOf(request.get('Origin')) ?? originOf(request.get('Referer'));
    if (!preview && !(await mayShow(from))) {
      const error =
        'This website is not in the list of websites that may show forms of this Vocator.';
      return void response.status(403).json({ error });
    }
    const { published: content } = form;
    if (!preview) {
      wasSeen(form, request);
    }
    const visit = visits.open(form.id, request.get('Referer'), preview);
    response.json({
      html: await show(form, request, visit, startWith(content, request.query)),
      css: stylesOf(content.look ?? form.look),
      look: content.look ?? 'theme',
      language: languageOfForm(content) ?? languageOf(request),
      direction: directionOf(content.blocks),
    });
  });

  router.get('/forms/:id', async (request, response) => {
    const form = await find(request);
    response.set(formHeaders(form?.published.after, frameAncestors(await websites())));
    if (!form) {
      return void response.status(404).send(drawGone(languageOf(request)));
    }
    wasSeen(form, request);
    const visit = visits.open(form.id, request.get('Referer'));
    response.send(await show(form, request, visit, startWith(form.published, request.query)));
  });

  /** The browser says it once, when someone begins to fill in the form. */
  router.post('/forms/:id/started', readBody, async ({ params, body }, response) => {
    const visit = visits.read(String(params.id), readSent(body)._token?.[0]);
    if (visit && !visit.preview) {
      await counts.start(visit.form, visit.id);
    }
    response.status(204).end();
  });

  router.post('/forms/:id', readBody, async (request, response) => {
    const form = await find(request);
    response.set(formHeaders(form?.published.after, frameAncestors(await websites())));
    const answer = answerFor(request, response);
    if (!form) {
      return answer(404, drawGone(languageOf(request)));
    }
    const { published } = form;
    const sent = readSent(request.body);
    const { ip: address } = request;
    // Every form that Vocator makes has a token. Without one, someone wrote the HTML.
    const isOwnHtml = form.ownHtml && !sent._token;
    const referer = request.get('Referer');
    const from = originOf(request.get('Origin')) ?? originOf(referer);
    if (isOwnHtml && !(await mayShow(from))) {
      return answer(403, drawGone(languageOf(request), true));
    }
    const visit = isOwnHtml
      ? visits.ofOwnHtml(form.id, sent, { address, referer })
      : visits.read(form.id, sent._token?.[0]);
    /** Someone who waited too long gets a new start, with everything that they filled in. */
    const again = async (status: number) =>
      answer(status, await show(form, request, visits.open(form.id), sent, { failed: true }));
    if (!visit) {
      return again(400);
    }
    // Whoever comes from another HTML goes on with the form of Vocator, which can show the errors.
    const wrong = async ({ errors }: ReadAnswers) => {
      const same = { token: sent._token?.[0] ?? '', puzzle: visit.id };
      const now = isOwnHtml ? visits.open(form.id, referer) : same;
      return answer(422, await show(form, request, now, sent, { errors }));
    };
    const upTo = stepOf(request, sent);
    if (upTo !== undefined) {
      const read = readAnswers(published, sent, questions, { hasScript: true, upTo });
      return read.errors.size ? wrong(read) : void response.json({ isRight: true });
    }

    if (visit.preview) {
      const read = readAnswers(published, sent, questions, { hasScript: true });
      if (read.errors.size) {
        return wrong(read);
      }
      const { type, link } = published.after;
      const done = type === 'message' ? drawDone : drawLeaving(link);
      return answer(200, done(published, { language: languageOf(request), look: form.look }));
    }

    const [trap] = sent['contact-url'] ?? [];
    const [proof] = sent._proof ?? [];
    const { reasons, refuse } = await findSpam(db, { visit, trap, proof, address });
    if (refuse) {
      return again(429);
    }
    const read = readAnswers(published, sent, questions, { hasScript: Boolean(proof) });
    if (read.errors.size) {
      return wrong(read);
    }
    const spam: string[] = reasons;
    if (!spam.length) {
      // Sensitive fields are never for plugins, and a deleted one can have been sensitive.
      const open = await openFields(db, { may: () => false });
      const fields = fieldsOf(published);
      const answers = Object.fromEntries(
        Object.entries(read.answers).filter(
          ([name]) => fields[name] === undefined || sure(open).includes(fields[name]),
        ),
      );
      const found = await spamChecks.find({
        ...{ form: { id: form.id, name: form.name }, answers, address },
        ...{ page: visit.page, seconds: secondsSince(visit) },
      });
      spam.push(...found);
    }
    const browserId = await findBrowser(request, sent._visitor?.[0]);
    if (!(await work.save(form, visit, read, { address, spam, browserId }))) {
      return again(409);
    }
    // Suspected spam gets the same answer, so nobody can find out what the checks look at.
    const { after } = published;
    if (after.type === 'message') {
      return answer(200, drawDone(published, { language: languageOf(request), look: form.look }));
    }
    const page = after.link.trim();
    if (request.get('Vocator-Form')) {
      return void response.json({ page });
    }
    response.redirect(303, page);
  });

  return router;
}

/**
 * The form as visitors get it, to try before it is published, at `/auth/api/forms/:id/preview`. It
 * checks the answers in the same way, and keeps nothing.
 */
export function formPreviewRouter({ db, allow, questions }: Tryout) {
  const router = Router();

  async function find(request: Request) {
    const id = z.uuid().parse(request.params.id);
    const version = request.query.version === 'live' ? 'published' : 'draft';
    const form = await db
      .selectFrom('forms')
      .select([`${version} as content`, 'publishedLook'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst();
    if (!form?.content) {
      return;
    }
    const { content, publishedLook } = form;
    const look =
      version === 'draft' ? await formLookOf(db, content) : (publishedLook ?? vocatorLook);
    // Vocator does not know the website, so the form is as plain as it can be there.
    return { content, look: content.look ?? look, action: `?version=${request.query.version}` };
  }
  const show = (
    form: Pick<Drawing, 'content' | 'action' | 'look'>,
    request: Request,
    more: Partial<Drawing> = {},
  ) =>
    draw(db, {
      ...{ ...form, plugins: questions, language: languageOf(request) },
      ...{ token: '', puzzle: '', sent: {}, isSent: false, ...more },
    });

  router.get('/:id/preview', allow('forms.view'), async (request, response) => {
    const form = await find(request);
    response.set(previewHeaders);
    if (!form) {
      return void response.status(404).send(drawGone(languageOf(request)));
    }
    response.send(await show(form, request));
  });

  router.post('/:id/preview', allow('forms.view'), readBody, async (request, response) => {
    const form = await find(request);
    response.set(previewHeaders);
    const answer = answerFor(request, response);
    if (!form) {
      return answer(404, drawGone(languageOf(request)));
    }
    const { content } = form;
    const sent = readSent(request.body);
    const upTo = stepOf(request, sent);
    const { errors } = readAnswers(content, sent, questions, { hasScript: true, upTo });
    if (errors.size) {
      return answer(422, await show(form, request, { sent, isSent: true, errors }));
    }
    if (upTo !== undefined) {
      return void response.json({ isRight: true });
    }
    // Nothing is saved, so it would be over before anyone sees what is over the form.
    if (content.sending) {
      await wait(1500);
    }
    const { type, link } = content.after;
    const done = type === 'message' ? drawDone : drawLeaving(link);
    answer(200, done(content, { language: languageOf(request), look: form.look }));
  });

  return router;
}

interface Tryout {
  db: Kysely<Database>;
  allow: PluginContext['allow'];
  questions: PluginQuestions;
}

const readBody = express.urlencoded({ extended: false, limit: '1mb', parameterLimit: 2000 });

/** Only Vocator itself can put the preview in a frame. */
const previewHeaders = formHeaders(undefined, "'self'");

/** The step that someone wants to leave, when the script only asks whether it is right. */
function stepOf(request: Request, sent: Sent) {
  if (request.get('Vocator-Form') !== 'step') {
    return;
  }
  const { data } = z.coerce.number().int().min(0).safeParse(sent._step?.[0]);
  return data ?? 0;
}

const draw = async (
  db: Kysely<Database>,
  form: Omit<Drawing, 'pictures' | 'errors'> & Partial<Drawing>,
) => drawForm({ errors: new Map(), pictures: await picturesOf(db, form.content), ...form });

/** Nothing for `null`, which browsers send when they do not want to say it. */
const originOf = (address = '') => (URL.canParse(address) ? new URL(address).origin : undefined);

export async function picturesOf(db: Kysely<Database>, content: FormContent) {
  const ids = picturesIn(content).map(({ picture }) => picture);
  if (!ids.length) {
    return new Map<string, Picture>();
  }
  const pictures = await db
    .selectFrom('pictures')
    .select(['id', 'type', 'width', 'height'])
    .where('id', 'in', ids)
    .execute();
  return new Map(
    pictures.map(({ width, height, ...picture }) => [
      picture.id,
      { path: mediaPath(picture), width, height },
    ]),
  );
}

/** The script puts the new page in the place of the old one. Without it, the browser shows it. */
const answerFor = (request: Request, response: Response) => (status: number, html: string) => {
  if (request.get('Vocator-Form')) {
    response.json({ html });
  } else {
    response.status(status).send(html);
  }
};

const languageOf = (request: Request) =>
  request.acceptsLanguages('en', 'nl') === 'nl' ? 'nl' : 'en';

/**
 * What a website already filled in, in the address of the form: `?course=pottery`. It cannot tick a box
 * for someone, because that would not be their own consent.
 */
function startWith({ blocks }: FormContent, query: Request['query']): Sent {
  const given = readSent(query);
  const sent: Sent = {};
  for (const { name, type } of questionsIn(blocks)) {
    if (type !== 'consent' && type !== 'checkbox' && given[name]) {
      sent[name] = given[name];
    }
  }
  return sent;
}
