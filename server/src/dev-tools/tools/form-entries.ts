import type { Insertable } from 'kysely';

import type { Database } from '@vocator/plugin-kit/server';

import type { FieldValue } from '../../field-types.ts';
import { fieldsOf, type Answers } from '../../form-answers.ts';
import { shownQuestions } from '../../form-conditions.ts';
import { questionsIn, type Question } from '../../form-content.ts';
import { networkOf } from '../../form-visits.ts';
import { sure } from '../../sure.ts';
import { pick, random, since, unique, type Tool } from '../tool.ts';

const messages = [
  'Is there still a place?',
  'I am looking forward to it.',
  'Can I bring a friend?',
];

type Person = Record<'firstName' | 'lastName' | 'email', string | null>;

/** An answer that fits the question, from the contact when they have it. */
function answerTo(question: Question, contact?: Person): FieldValue | undefined {
  const { name } = question;
  if (name === 'first_name') {
    return contact?.firstName ?? undefined;
  }
  if (name === 'last_name') {
    return contact?.lastName ?? undefined;
  }
  switch (question.type) {
    case 'email':
      return contact?.email ?? `${unique()}@example.com`;
    case 'dropdown':
    case 'radio':
      return pick(question.options).value;
    case 'checkboxes':
      return question.options.filter(() => random(2)).map(({ value }) => value);
    case 'checkbox':
    case 'consent':
      return random(3) > 0;
    case 'long-text':
      return pick(messages);
    case 'number':
    case 'rating':
      return 1 + random(5);
    case 'slider':
      return random(20) * 25;
    case 'date':
      return new Date(Date.now() + random(90) * 86_400_000).toISOString().slice(0, 10);
    case 'country':
      return pick(['NL', 'BE', 'DE']);
    case 'hidden':
      return question.default;
    case 'phone':
      return `+316${10_000_000 + random(89_999_999)}`;
    default:
      return undefined;
  }
}

export default {
  title: 'Form entries',
  description: 'For published forms, some with spam.',
  order: 6,
  count: 100,
  /**
   * Sends in the forms that are live, with some entries as spam, and adds them to the timelines.
   */
  async add(db, count) {
    const forms = await db
      .selectFrom('forms')
      .select(['id', 'name', 'published', 'publishedAt'])
      .where('published', 'is not', null)
      .where('deletedAt', 'is', null)
      .execute();
    if (!forms.length) {
      return 0;
    }
    const contacts = await db
      .selectFrom('contacts')
      .select(['id', 'firstName', 'lastName', 'email'])
      .where('email', 'is not', null)
      .limit(count)
      .execute();
    const made: Insertable<Database['formEntries']>[] = [];
    const events: Insertable<Database['contactEvents']>[] = [];
    for (let n = 0; n < count; n++) {
      const form = pick(forms);
      const isSpam = n % 10 === 9;
      const contact = isSpam || !contacts.length ? undefined : pick(contacts);
      const [answers, labels]: [Answers, Record<string, string | string[]>] = [{}, {}];
      const consents: Database['formEntries']['consents'] = {};
      const { blocks } = sure(form.published);
      const given = new Map(
        questionsIn(blocks).map((question) => [question.name, answerTo(question, contact)]),
      );
      // As the browser would send it, to know which questions this person got.
      const sent = Object.fromEntries(
        [...given].map(([name, value]) => [name, [value || []].flat().map(String)]),
      );
      for (const { block: question } of shownQuestions(blocks, sent, () => undefined)) {
        const value = given.get(question.name);
        if (value === undefined) {
          continue;
        }
        answers[question.name] = value;
        if ('options' in question) {
          const labelOf = (value: string) =>
            sure(question.options.find((option) => option.value === value)).label;
          labels[question.name] = Array.isArray(value)
            ? value.map(labelOf)
            : labelOf(String(value));
        }
        if (question.type === 'consent' && value) {
          consents[question.name] = { text: question.title, checked: false };
        }
      }
      const id = crypto.randomUUID();
      const createdAt = since(sure(form.publishedAt));
      const address = `198.51.100.${random(250)}`;
      made.push({
        ...{ id, formId: form.id, contactId: contact?.id ?? null, createdAt },
        ...{ answers, labels, consents, fields: fieldsOf(sure(form.published)) },
        ...{ spam: isSpam ? [pick(['trap', 'fast', 'many', 'puzzle'])] : null, problem: null },
        ...{ address, network: networkOf(address), visit: unique() },
        ...{
          page: 'https://atelier.example/courses',
          utm: random(2) ? { utm_source: 'news' } : {},
        },
      });
      if (contact) {
        const details = { form: { id: form.id, name: form.name, entry: id } };
        events.push({ contactId: contact.id, kind: 'form.sent', at: createdAt, details });
      }
    }
    await db.insertInto('formEntries').values(made).execute();
    if (events.length) {
      await db.insertInto('contactEvents').values(events).execute();
    }
  },
} satisfies Tool;
