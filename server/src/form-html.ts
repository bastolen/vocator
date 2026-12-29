import { questionsIn, type FormBlock, type FormContent, type Question } from './form-content.ts';

/**
 * The HTML for people who write their own form, to start from. The screen shows it, so nothing in here
 * needs the server. It has only what a form needs, because the rest is up to them.
 */

const safe = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escape = (text: string) => text.replace(/[&<>"]/g, (sign) => safe[sign as keyof typeof safe]);
/** A comment cannot have two dashes in it. */
const note = (text: string) => `<!-- ${text.replace(/-{2,}/g, '-')} -->`;

type Notes = Record<'plugin' | 'country' | 'condition' | 'trap', string>;

export function ownHtmlOf(content: FormContent, address: string, notes: Notes) {
  const { blocks, texts } = content;
  // The conditions themselves are up to whoever writes the form. Until then, nobody has to answer
  // a question that Vocator would skip.
  const conditional = conditionalIn(blocks);
  const parts = questionsIn(blocks).map((question) =>
    drawQuestion(question, notes, !conditional.has(question.id)),
  );
  return `<form method="post" action="${escape(address)}">
${[conditional.size ? note(notes.condition) : '', ...parts].filter(Boolean).join('\n\n')}

${note(notes.trap)}
<div hidden><input name="contact-url" autocomplete="off"></div>

<button>${escape(texts.submit)}</button>
</form>`
    .split('\n')
    .map((line) => (/^<\/?form/.test(line) || !line ? line : `  ${line}`))
    .join('\n');
}

/** The questions with a condition, on themselves or on something around them. */
function conditionalIn(blocks: FormBlock[]) {
  const found = new Set<string>();
  let isStepConditional = false;
  for (const block of blocks) {
    if (block.type === 'step') {
      isStepConditional = Boolean(block.showIf);
    } else if (isStepConditional || ('showIf' in block && block.showIf)) {
      questionsIn([block]).forEach(({ id }) => found.add(id));
    } else if (block.type === 'section') {
      conditionalIn(block.blocks).forEach((id) => found.add(id));
    } else if (block.type === 'columns') {
      for (const { blocks } of block.columns) {
        conditionalIn(blocks).forEach((id) => found.add(id));
      }
    }
  }
  return found;
}

/** One question as plain HTML, with only what a browser needs to send the answer. */
function drawQuestion(question: Question, notes: Notes, canRequire: boolean): string {
  const { type, title } = question;
  const name = `name="${escape(question.name)}"`;
  const must = canRequire && type !== 'hidden' && question.required ? ' required' : '';
  const labelled = (field: string) => `<label>\n  ${escape(title)}\n  ${field}\n</label>`;
  const choices = (
    kind: 'radio' | 'checkbox',
    options: { label: string; value: string }[],
    must = '',
  ) =>
    [
      `<fieldset>\n  <legend>${escape(title)}</legend>`,
      ...options.map(
        ({ label, value }) =>
          `  <label><input type="${kind}" ${name} value="${escape(value)}"${must}> ${escape(label)}</label>`,
      ),
      '</fieldset>',
    ].join('\n');
  switch (type) {
    case 'hidden':
      return `<input type="hidden" ${name} value="${escape(question.default ?? '')}">`;
    case 'long-text':
      return labelled(`<textarea ${name}${must}></textarea>`);
    case 'dropdown':
      return labelled(
        [
          `<select ${name}${must}>`,
          '    <option value=""></option>',
          ...question.options.map(
            ({ label, value }) => `    <option value="${escape(value)}">${escape(label)}</option>`,
          ),
          '  </select>',
        ].join('\n'),
      );
    case 'radio':
      return choices('radio', question.options, must);
    case 'checkboxes':
      return choices('checkbox', question.options);
    case 'rating': {
      const stars = Array.from({ length: question.most }, (_, index) => String(index + 1));
      return choices(
        'radio',
        stars.map((value) => ({ label: value, value })),
        must,
      );
    }
    case 'checkbox':
    case 'consent':
      return `<label><input type="checkbox" ${name} value="yes"${must}> ${escape(title)}</label>`;
    case 'slider':
      return labelled(
        `<input type="range" ${name} min="${question.least}" max="${question.most}" step="${question.step}">`,
      );
    case 'country':
      return `${note(notes.country)}\n${labelled(`<input ${name}${must}>`)}`;
    case 'plugin':
      return `${note(notes.plugin)}\n${labelled(`<input ${name}${must}>`)}`;
    default: {
      const kinds: Record<string, string> = {
        ...{ email: 'email', phone: 'tel', url: 'url', number: 'number', date: 'date' },
        'date-time': 'datetime-local',
      };
      return labelled(`<input type="${kinds[type] ?? 'text'}" ${name}${must}>`);
    }
  }
}
