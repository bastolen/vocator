import { formAfter, FormContent, formTexts, type FormBlock } from '../../form-content.ts';
import type { RuleGroup } from '../../rules.ts';
import { sure } from '../../sure.ts';
import { newRevision, past, pick, random, since, unique, type Tool } from '../tool.ts';

const titles = [
  ...['Sign up for a course', 'Ask a question', 'Open day', 'Newsletter', 'Rate your course'],
  ...['Rent the studio', 'Become a teacher', 'Gift card'],
];
const courses = ['Ceramics', 'Life drawing', 'Etching', 'Watercolour'].map((label) => ({
  ...{ label, value: label },
}));

/** Every kind of question, so there is something of everything to look at. */
const makeBlocks = (title: string): FormBlock[] => {
  const id = unique;
  const extra: FormBlock[] = [
    { id: id(), type: 'phone', title: 'Phone number', name: 'phone', field: 'phone' },
    { id: id(), type: 'radio', title: 'Your level', name: 'level', options: courses.slice(0, 2) },
    { id: id(), type: 'checkboxes', title: 'Interests', name: 'interests', options: courses },
    { id: id(), type: 'long-text', title: 'Your message', name: 'message' },
    { id: id(), type: 'date', title: 'From when?', name: 'start' },
    { id: id(), type: 'number', title: 'How many people?', name: 'people', least: 1, most: 12 },
    { id: id(), type: 'rating', title: 'How was it?', name: 'rating', most: 5 },
    { id: id(), type: 'country', title: 'Country', name: 'country' },
    {
      ...{ id: id(), type: 'slider', title: 'Budget', name: 'budget' },
      least: 0,
      most: 500,
      step: 25,
    },
    { id: id(), type: 'url', title: 'Your website', name: 'website' },
    { id: id(), type: 'hidden', title: 'Campaign', name: 'campaign', default: 'spring' },
  ];
  const chosen = extra.filter(() => random(3) === 0);
  const course = id();
  const ofCourse = (value: string): RuleGroup => ({
    ...{ match: 'all', rules: [{ on: course, is: 'any', value: [value] }] },
  });
  /** For half of the forms: another step, with questions that only some people get. */
  const more: FormBlock[] = [
    { id: id(), type: 'step' },
    {
      ...{ id: course, type: 'dropdown', title: 'Which course?', name: 'course' },
      ...{ required: true, options: courses },
    },
    {
      ...{ id: id(), type: 'section', showIf: ofCourse('Ceramics') },
      blocks: [
        { id: id(), type: 'checkbox', title: 'I bring my own clay', name: 'own_clay' },
        { id: id(), type: 'text', title: 'What do you want to make?', name: 'plan' },
      ],
    },
    { id: id(), type: 'step', showIf: ofCourse('Etching') },
    { id: id(), type: 'date', title: 'Which day suits you?', name: 'day', required: true },
  ];
  return [
    { id: id(), type: 'heading', level: 1, text: title },
    {
      ...{ id: id(), type: 'columns' },
      columns: (['first_name', 'last_name'] as const).map((name) => {
        const title = name === 'first_name' ? 'First name' : 'Last name';
        return { width: 1, blocks: [{ id: id(), type: 'text', title, name, field: name }] };
      }),
    },
    {
      ...{ id: id(), type: 'email', title: 'Email address', name: 'email' },
      ...{ field: 'email', required: true },
    },
    ...chosen,
    ...(random(2) ? more : []),
    {
      ...{ id: id(), type: 'consent', title: 'I want to receive emails', name: 'newsletter' },
      marketing: true,
    },
  ];
};

export default {
  title: 'Forms',
  description: 'Some published, some drafts.',
  order: 5,
  count: 15,
  async add(db, count) {
    const makers = await db.selectFrom('users').select('id').where('active', '=', true).execute();
    const make = (title: string) =>
      FormContent.parse({
        format: 1,
        blocks: makeBlocks(title),
        texts: formTexts.en,
        after: formAfter.en,
      });
    const forms = Array.from({ length: count }, (_, n) => {
      const name = pick(titles);
      const live = make(name);
      const isLive = n % 3 !== 2;
      const isNewer = isLive && n % 4 === 1;
      const publishedRevision = isLive ? newRevision() : null;
      const maker = makers.length ? pick(makers).id : null;
      const createdAt = past();
      const publishedAt = isLive ? since(createdAt) : null;
      return {
        ...{ name, published: isLive ? live : null, publishedRevision, publishedAt },
        // Only the heading is new, because published questions keep their names.
        draft: isNewer ? { ...live, blocks: withNew(live.blocks) } : live,
        revision: isNewer || !publishedRevision ? newRevision() : publishedRevision,
        ...{ createdBy: maker, changedBy: maker, createdAt },
        changedAt: since(publishedAt ?? createdAt),
      };
    });
    await db.insertInto('forms').values(forms).execute();
  },
} satisfies Tool;

const withNew = ([heading, ...blocks]: FormBlock[]): FormBlock[] => [
  sure(heading),
  {
    id: unique(),
    type: 'paragraph',
    lines: [{ text: [{ type: 'text', text: 'Places are limited.' }] }],
  },
  ...blocks,
];
