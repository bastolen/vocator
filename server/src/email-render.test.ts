import { expect, test } from 'vitest';

import {
  Content,
  findProblems,
  isGoodLink,
  type Block,
  type Line,
  type Part,
} from './email-content.ts';
import {
  addressOf,
  fill,
  fillHtml,
  fillSubject,
  findMistake,
  linkName,
  linksIn,
  render,
  toMjml,
  type Pieces,
} from './email-render.ts';
import { ownLook } from './email-style.ts';
import { sure } from './sure.ts';

const text = (text: string): Part => ({ type: 'text', text });
const firstName = (fallback: string): Part => ({
  ...{ type: 'field', field: 'contact:first_name' },
  fallback,
});
const line = (...text: Part[]): Line => ({ text });
const email = (blocks: Block[], subject = [text('Hello')], preview: Part[] = []) =>
  Content.parse({ format: 3, subject, preview, blocks });

test('every kind of block becomes HTML and plain text', async () => {
  const { html, plain } = await render(
    email([
      { id: 'a', type: 'heading', text: [text('Clay evenings')] },
      {
        id: 'b',
        type: 'text',
        lines: [line(text('One\ntwo')), line(text('Three'))],
      },
      { id: 'c', type: 'line' },
      { id: 'd', type: 'heading', level: 4, text: [text('When')] },
      { id: 'e', type: 'button', text: [text('Join')], link: 'https://example.com/?a=1&b=2' },
    ]),
  );
  const page = fillHtml(html, {});
  expect(page).toMatch(/<h1 [^>]*>Clay evenings<\/h1>/);
  expect(page).toMatch(/font-size:18px[^>]*><h4 [^>]*>When<\/h4>/);
  expect(page).toContain('One<br>two</p>');
  expect(page).toContain('href="https://example.com/?a=1&#38;b=2"');
  expect(page).toContain('border-top:solid 1px');
  // Nothing is loaded from elsewhere.
  expect(page).not.toMatch(/<link|@import|url\(|src=/);
  expect(fill(plain, {})).toBe(
    'Clay evenings\n\nOne\ntwo\n\nThree\n\n---\n\nWhen\n\nJoin: https://example.com/?a=1&b=2',
  );
});

test('a merge tag in the address of a link is encoded, and never changes the website', async () => {
  const query = '?name={{contact:first_name|dear friend}}&b=2#{{contact:email|none}}';
  const link = `https://example.com/{{contact:last_name}}${query}`;
  const blocks: Block[] = [
    { id: 'a', type: 'button', text: [text('Join')], link },
    {
      id: 'b',
      type: 'text',
      lines: [line({ type: 'text', text: 'Here', link }, text(' {{contact:email}}'))],
    },
  ];
  const content = { ...email(blocks), utm: { source: 'news' } };
  // The editor makes a field of this one, but it is still here as text.
  expect(findProblems(content)).toMatchObject([{ problem: 'tag', detail: '{{contact:email}}' }]);
  const { html, plain } = await render(content);
  const person = {
    'contact:first_name': 'Ada & "Bo"?',
    'contact:last_name': '../x',
    'contact:email': 'a@example.com',
  };
  const filled =
    'https://example.com/..%2Fx?name=Ada%20%26%20%22Bo%22%3F&b=2&utm_source=news#a%40example.com';
  const empty = 'https://example.com/?name=dear%20friend&b=2&utm_source=news#none';
  // Only in an address. In a text, someone wrote the braces themselves.
  expect(fill(plain, person)).toBe(`Join: ${filled}\n\nHere (${filled}) {{contact:email}}`);
  expect(fill(plain, {})).toBe(`Join: ${empty}\n\nHere (${empty}) {{contact:email}}`);
  expect(fillHtml(html, person).split(`href="${filled.replaceAll('&', '&#38;')}"`)).toHaveLength(3);
  // Whoever sends it can put another address in its place, and still knows the whole one.
  expect(html.filter((piece) => typeof piece === 'object' && 'address' in piece)).toHaveLength(2);

  // The same as code.
  const mjml = await toMjml(content);
  expect(mjml).toContain(
    '?name={{contact:first_name|dear friend}}&#38;b=2#{{contact:email|none}}"',
  );
  const coded = await render({ ...content, mjml });
  expect(fill(coded.plain, person)).toContain(filled);
  expect(fill(coded.plain, person)).toContain('{{contact:email}}');

  const problemOf = (link: string) =>
    findProblems(email([{ id: 'a', type: 'button', text: [text('Join')], link }]))[0]?.problem;
  for (const bad of [
    'https://{{contact:first_name}}.example.com/',
    'https://{{contact:first_name|example.com}}',
    '{{contact:first_name|https://example.com}}.example.com',
    '{{contact:first_name|https://example.com}}{{contact:last_name}}',
    '{{email:view_online_link}}/more',
    'https://example.com{{contact:first_name}}',
    'https://example.com\\{{contact:first_name}}',
    'mailto:{{contact:email}}',
    'javascript:alert({{contact:first_name}})',
  ]) {
    expect([bad, problemOf(bad)]).toEqual([bad, 'link-field']);
  }
  for (const bad of ['', '|', '|none', '|javascript:alert(1)', '|https://ada@example.com']) {
    expect([bad, problemOf(`{{contact:site${bad}}}/offer`)]).toEqual([bad, 'link-default']);
  }
  expect(problemOf('{{contact:site|https://example.com}}?a={{town}}')).toBe('tag');
  expect(problemOf('https://example.com/{{town}}')).toBe('tag');
  expect(problemOf('example.com')).toBe('link');
});

test('a merge tag can say to which website a link goes', async () => {
  const site = '{{contact:site|https://example.com/all}}';
  const link = `${site}/offer?name={{contact:first_name|there}}`;
  const blocks: Block[] = [
    { id: 'a', type: 'button', text: [text('Go')], link },
    { id: 'b', type: 'text', lines: [line({ type: 'text', text: 'Here', link: site })] },
  ];
  const content = { ...email(blocks), utm: { source: 'news' } };
  expect(findProblems(content)).toEqual([]);
  const coded = { ...content, mjml: await toMjml(content) };
  expect(findProblems(coded)).toEqual([]);

  for (const { html, plain } of [await render(content), await render(coded)]) {
    expect([...new Set(linksIn({ html, plain }).map(linkName))]).toEqual([link, site]);
    const goes = (site?: string) => {
      const person = { 'contact:site': site, 'contact:first_name': 'Ada & Bo' };
      const [button, words] = linksIn({ html, plain }).map((link) => addressOf(link, person));
      expect(fillHtml(html, person)).toContain(`href="${button?.replaceAll('&', '&#38;')}"`);
      return [button, words];
    };
    const end = 'name=Ada%20%26%20Bo&utm_source=news';
    expect(goes('shop.example')).toEqual([
      `https://shop.example/offer?${end}`,
      'https://shop.example/?utm_source=news',
    ]);
    // What is in the address of this person stays.
    expect(goes('https://shop.example/nl?id=7&utm_source=shop#top')).toEqual([
      'https://shop.example/nl/offer?id=7&utm_source=shop&name=Ada%20%26%20Bo#top',
      'https://shop.example/nl?id=7&utm_source=shop#top',
    ]);
    for (const bad of [undefined, ' ', 'none', 'javascript:alert(1)', 'https://a:b@shop.example']) {
      expect(goes(bad)).toEqual([
        `https://example.com/all/offer?${end}`,
        'https://example.com/all?utm_source=news',
      ]);
    }
  }
});

test('code has the same rules for a merge tag in a link', async () => {
  const code = (link: string) => ({
    ...email([]),
    mjml: `<mjml><mj-body><mj-section><mj-column><mj-button href="${link}">Go</mj-button></mj-column></mj-section></mj-body></mjml>`,
  });
  const problemOf = (link: string) => findProblems(code(link))[0];
  const without = '{{contact:site}}/offer';
  expect(problemOf(without)).toEqual({ at: 'mjml', problem: 'link-default', detail: without });
  for (const bad of ['https://{{contact:site}}', '{{contact:site|https://example.com}}.nl']) {
    expect(problemOf(bad)).toEqual({ at: 'mjml', problem: 'link-field', detail: bad });
  }
  for (const good of [
    '{{ contact:site | example.com }}?a=1&amp;b={{contact:first_name}}',
    'https://example.com/{{contact:first_name}}',
    'mailto:{{contact:email}}',
    '{{email:view_online_link}}',
    '#',
  ]) {
    expect([good, problemOf(good)]).toEqual([good, undefined]);
  }
  // One from before still opens the address that someone has.
  const { html } = await render(code(without));
  expect(fillHtml(html, { 'contact:site': 'shop.example' })).toContain(
    'href="https://shop.example/offer"',
  );
  const view = await render(code('{{email:view_online_link}}'));
  expect(linksIn(view)).toEqual([]);
});

test('nothing that someone writes becomes a tag, also not one of MJML', async () => {
  const bad = [
    '<script>alert(1)</script>',
    '</mj-text><mj-raw><b>raw</b></mj-raw><mj-text>',
    '<mj-include path="/etc/passwd" type="html" />',
    '<mj-include path="./package.json" />',
    '<!--[if mso]><b>office</b><![endif]-->',
    '"><img src=x onerror=alert(1)>',
    '{{contact:first_name }} [[ firstName ]]',
  ].join('\n');
  const { html, plain } = await render(
    email(
      [
        { id: 'a', type: 'heading', text: [text(bad)] },
        { id: 'b', type: 'text', lines: [line(text(bad), firstName(bad.slice(0, 200)))] },
        { id: 'c', type: 'button', text: [text(bad)], link: `https://example.com/"><script>` },
      ],
      [text(bad)],
      [text(bad)],
    ),
  );
  for (const page of [fillHtml(html, {}), fillHtml(html, { 'contact:first_name': bad })]) {
    expect(page).not.toMatch(/<(script|mj-|img|b>)/);
    expect(page).not.toContain('denied');
    expect(page).not.toContain('"private"');
    expect(page).toContain('&#60;mj-include path=&#34;/etc/passwd&#34;');
    expect(page).toContain('{{contact:first_name }}');
    // Outside the quotes of an attribute there is nothing either.
    expect(page.replace(/"[^"]*"/g, '')).not.toMatch(/<[^>]* onerror/);
  }
  expect(fill(plain, {})).toContain('<script>alert(1)</script>');
});

test('a field is a place that each person fills in, with a fallback', async () => {
  const content = email(
    [{ id: 'a', type: 'text', lines: [line(text('Hi '), firstName('there'), text('!'))] }],
    [text('For\n'), firstName('you')],
  );
  const { html, plain } = await render(content);
  expect(plain).toEqual(['Hi ', { field: 'contact:first_name', fallback: 'there' }, '!']);
  expect(html.filter((piece) => typeof piece !== 'string').length).toBeGreaterThan(1);

  expect(fill(plain, { 'contact:first_name': 'Ada' })).toBe('Hi Ada!');
  expect(fill(plain, { 'contact:first_name': '  ' })).toBe('Hi there!');
  expect(fillHtml(html, { 'contact:first_name': '<b>Ada</b> & "co"' })).toContain(
    'Hi &#60;b&#62;Ada&#60;/b&#62; &#38; &#34;co&#34;!',
  );
  // A name that looks like a place stays a name.
  const mark = '00000000-0000-0000-0000-000000000000:0;';
  expect(fill(plain, { 'contact:first_name': mark })).toBe(`Hi ${mark}!`);
  // Always one line, so nothing can add a header to the email.
  expect(fillSubject(content.subject, { 'contact:first_name': 'Ada\r\nBcc: x@example.com' })).toBe(
    'For Ada Bcc: x@example.com',
  );
});

test('only safe addresses become a link', async () => {
  const good = [
    'https://example.com',
    'HTTP://example.com/a?b=c#d',
    'mailto:hello@example.com?subject=Hi',
    'tel:+31201234567',
  ];
  const bad = [
    '',
    'example.com',
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'java\nscript:alert(1)',
    ' javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:x',
    'file:///etc/passwd',
    '//example.com',
    'https:example.com',
    'https://',
    'https://example.com/a b',
    'mailto:nobody',
    'tel:call-me',
  ];
  expect(good.filter((link) => !isGoodLink(link))).toEqual([]);
  expect(bad.filter(isGoodLink)).toEqual([]);
  for (const link of bad) {
    const content = email([{ id: 'a', type: 'button', text: [text('Go')], link }]);
    const { html, plain } = await render(content);
    expect(fillHtml(html, {})).not.toContain('href');
    expect(fill(plain, {})).toBe('Go');
    expect(findProblems(content)).toEqual([{ at: 'a-link', problem: 'link' }]);
  }
});

test('an email in Arabic or Hebrew reads from right to left', async () => {
  const page = async (words: string) =>
    fillHtml(
      (await render(email([{ id: 'a', type: 'text', lines: [line(text(words))] }], []))).html,
      {},
    );
  expect(await page('2027: مرحبا')).toMatch(/<html [^>]*dir="rtl"[^]*text-align:right/);
  expect(await page('Hello مرحبا')).toMatch(/<html [^>]*dir="ltr"/);
});

test('the format refuses what it does not know, and says what is unfinished', () => {
  const parse = (change: object) =>
    Content.safeParse({ format: 3, subject: [], preview: [], blocks: [], ...change }).success;
  expect(parse({})).toBe(true);
  expect(parse({ format: 4 })).toBe(false);
  expect(parse({ blocks: [{ id: 'a', type: 'html', html: '<b>' }] })).toBe(false);
  expect(parse({ subject: [{ type: 'field', field: 'password', fallback: '' }] })).toBe(false);
  expect(parse({ subject: ['text'] })).toBe(false);

  const content = email(
    [
      { id: 'a', type: 'heading', text: [text('  ')] },
      { id: 'b', type: 'text', lines: [line(firstName(''))] },
      { id: 'c', type: 'button', text: [], link: 'https://example.com' },
    ],
    [],
  );
  expect(findProblems(content).map(({ at }) => at)).toEqual(['subject', 'a', 'c']);
  expect(findProblems(email([]))).toEqual([{ at: 'blocks', problem: 'empty' }]);
  // What PostgreSQL cannot keep is left out.
  expect(email([], [text('a\0b\ud800')]).subject).toEqual([text('ab\ufffd')]);
});

const rich: Block[] = [
  {
    id: 'a',
    type: 'text',
    lines: [
      line(
        text('Read '),
        { ...text('all '), link: 'https://example.com/?a=1&b=2' },
        { ...text('about it'), bold: true, link: 'https://example.com/?a=1&b=2' },
        { ...text('!'), italic: true, link: 'javascript:alert(1)' },
      ),
    ],
  },
  { id: 'e', type: 'list', items: [line(text('Clay')), line(firstName('you {x} | y'))] },
  { id: 'q', type: 'quote', lines: [line(text('Go <on>'))], by: 'Ada {x}', look: 'pull' },
  { id: 'f', type: 'list', ordered: true, items: [line(text('{{contact:first_name}}'))] },
  {
    id: 'b',
    type: 'columns',
    columns: [
      {
        width: 1,
        blocks: [{ id: 'c', type: 'heading', level: 3, align: 'center', text: [text('When')] }],
      },
      {
        width: 3,
        blocks: [{ id: 'd', type: 'button', text: [text('Go')], link: 'https://example.com' }],
      },
    ],
  },
];

test('text has bold, links and lists, and columns have widths', async () => {
  const { html, plain } = await render(email(rich));
  const page = fillHtml(html, {});
  expect(page).toContain(
    '<a href="https://example.com/?a=1&#38;b=2" style="color:inherit">all <strong>about it</strong></a><em>!</em>',
  );
  expect(page).toMatch(/<ul [^>]*>(<li [^>]*>[^<]*<\/li>){2}<\/ul>/);
  expect(page).toMatch(/<ol [^>]*><li [^>]*>[^<]*<\/li><\/ol>/);
  expect(page).toContain('mj-column-per-25');
  expect(page).toContain('mj-column-per-75');
  expect(page).not.toContain('javascript');
  expect(fill(plain, { 'contact:first_name': 'Ada' })).toBe(
    'Read all about it (https://example.com/?a=1&b=2)!\n\n- Clay\n- Ada\n\n> Go <on>\nAda {x}\n\n1. {{contact:first_name}}\n\nWhen\n\nGo: https://example.com',
  );
});

test('a quote has its line at the start, and a pull quote is large with the name below', async () => {
  const lines = [line(text('Clay\nwaits')), line(firstName('you'))];
  const quote = { id: 'a', type: 'quote' as const, lines, by: '<b>Noor</b> ' };
  const made = await render(email([quote]));
  const page = fillHtml(made.html, {});
  expect(page).toContain('border-left:3px solid #1f1f1f;padding-left:16px');
  expect(page).toMatch(
    /<blockquote style="margin:0"><p [^>]*>Clay<br ?\/?>waits<\/p><p [^>]*>you<\/p>/,
  );
  expect(page).toMatch(/<\/blockquote><p [^>]*>&#60;b&#62;Noor/);
  expect(fill(made.plain, {})).toBe('> Clay\n> waits\n>\n> you\n<b>Noor</b>');

  const pull = await render(email([{ ...quote, by: ' ', look: 'pull' as const }]));
  const large = fillHtml(pull.html, {});
  expect(large).toContain('<td align="center" style="border-top:3px');
  expect(large).toMatch(/<div\s+style="[^"]*font-size:22px;line-height:32px;text-align:center/);
  // Outlook on Windows does not take these from around the table.
  expect(large).toMatch(/<td align="center" style="[^"]*font-size:22px;[^"]*line-height:32px/);
  expect(large).not.toMatch(/<\/blockquote><p/);
  const arabic = await render(email([{ ...quote, lines: [line(text('مرحبا'))] }], [text('مرحبا')]));
  expect(fillHtml(arabic.html, {})).toContain('border-right:3px');
  expect(findProblems(email([{ ...quote, lines: [] }]))).toContainEqual({
    at: 'a',
    problem: 'empty',
  });
});

test('blocks go on as MJML with the same result', async () => {
  const content = email(rich, [text('Hello')], [text('Look')]);
  // The blocks are still there for when someone goes back, and do not count.
  const code = {
    ...content,
    blocks: [{ id: 'old', type: 'line' as const }],
    mjml: await toMjml(content),
  };
  expect(findProblems(code)).toEqual([]);
  expect(await findMistake(code)).toBeUndefined();
  const letters = (html: string) =>
    html.replace(/&#(\d+);|\s+/g, (_, n) => (n ? String.fromCharCode(n) : ''));
  for (const person of [{}, { 'contact:first_name': '<b>Ada</b>' }]) {
    const [one, other] = [await render(content), await render(code)];
    expect(letters(fillHtml(other.html, person))).toBe(letters(fillHtml(one.html, person)));
  }
  expect(fill((await render(code)).plain, {})).toContain('- you {x} | y');
});

test('code cannot read files, and says what is wrong', async () => {
  const code = (body: string) => ({
    ...email([]),
    mjml: `<mjml><mj-body><mj-section><mj-column>${body}</mj-column></mj-section></mj-body></mjml>`,
  });
  const include = code(
    '<mj-include path="./package.json" /><mj-include path="/etc/passwd" type="html" />',
  );
  const page = fillHtml((await render(include)).html, {});
  expect(page).not.toMatch(/"private"|root:/);
  expect(await findMistake(code('<mj-foo />'))).toMatch(/^Line 1: .*mj-foo/);
  expect(await findMistake(code('<mj-text>Hi {{ email | friend }}</mj-text>'))).toBeUndefined();
  expect(findProblems(code(''))).toEqual([]);
  expect(findProblems({ ...email([]), mjml: ' ' })).toEqual([{ at: 'mjml', problem: 'empty' }]);
  // Half a tag is no reason to fail.
  expect((await render({ ...email([]), mjml: 'hello' })).html).toEqual([]);
});

test('a list has levels, a first number, and can count down', async () => {
  const item = (words: string, level?: number) => ({
    text: [text(words)],
    ...(level && { level }),
  });
  const items = [item('One'), item('In', 1), item('Deep', 4), item('Two'), item('Three')];
  const show = async (list: object, subject = 'Hello') => {
    const block = { id: 'a', type: 'list' as const, items, ...list };
    const { html, plain } = await render(email([block], [text(subject)]));
    const page = fillHtml(html, {});
    return { page, list: sure(page.match(/<[ou]l[^]*<\/[ou]l>/))[0], plain: fill(plain, {}) };
  };
  const bullets = await show({});
  expect(bullets.list.replace(/ (class|style)="[^"]*"/g, '')).toBe(
    '<ul><li>One<ul><li>In<ul><li>Deep</li></ul></li></ul></li><li>Two</li><li>Three</li></ul>',
  );
  // Outlook on Windows does nothing with padding here, and adds its own space to the margin.
  expect(bullets.page).toContain(
    '<!--[if mso]><style>.v-items{margin-left:-24px !important}</style><![endif]-->',
  );
  expect(bullets.list).toMatch(/^<ul class="v-items" style="[^"]*margin-left:24px;padding:0/);
  expect(bullets.plain).toBe('- One\n   - In\n      - Deep\n- Two\n- Three');
  const five = await show({ ordered: true, start: 5 });
  expect(five.list).toMatch(/^<ol class="v-items" start="5"/);
  expect(five.plain).toBe('5. One\n   1. In\n      1. Deep\n6. Two\n7. Three');
  // Not every email program knows `reversed`, so every item has its number.
  const down = await show({ ordered: true, reversed: true });
  expect(down.list).not.toMatch(/reversed|start=/);
  expect(down.list.match(/value="\d+"/g)).toEqual(['value="3"', 'value="2"', 'value="1"']);
  expect(down.plain).toBe('3. One\n   1. In\n      1. Deep\n2. Two\n1. Three');
  const arabic = await show({}, 'مرحبا بكم');
  expect(arabic.list).toMatch(/^<ul class="v-items" style="[^"]*margin-right:24px/);
  expect(arabic.page).toContain('.v-items{margin-right:-24px !important}');
  expect((await show({ ordered: true, reversed: true, start: 10 })).plain).toMatch(/^10\. One/);
  const wrong = { id: 'a', type: 'list', items: [item('x', 5)] };
  expect(Content.safeParse({ ...email([]), blocks: [wrong] }).success).toBe(false);
  expect(findProblems(email([{ id: 'a', type: 'list', items: [line()] }]))).toEqual([
    { at: 'a', problem: 'empty' },
  ]);
});

test('a row has two to four columns, and no rows inside', () => {
  const parse = (...columns: object[]) =>
    Content.safeParse({
      ...{ format: 3, subject: [], preview: [] },
      blocks: [{ id: 'a', type: 'columns', columns }],
    }).success;
  const one = { width: 1, blocks: [] };
  expect(parse(one, one)).toBe(true);
  expect(parse(one, { width: 3, blocks: [] })).toBe(true);
  expect(parse(one)).toBe(false);
  expect(parse(one, one, one, one, one)).toBe(false);
  expect(parse(one, { width: 5, blocks: [] })).toBe(false);
  expect(
    parse(one, { width: 1, blocks: [{ id: 'b', type: 'columns', columns: [one, one] }] }),
  ).toBe(false);
  expect(findProblems(email([{ id: 'a', type: 'columns', columns: [one, one] }]))).toEqual([
    { at: 'a', problem: 'empty' },
  ]);
});

test('UTM tags come behind every web link, also in code', async () => {
  const link = (link: string, text = link): Part => ({ type: 'text', text, link });
  const content = {
    ...email([
      { id: 'a', type: 'button', text: [text('Join')], link: 'https://example.com/?a=1#top' },
      {
        id: 'b',
        type: 'text',
        lines: [
          line(link('https://example.com')),
          line(link('https://example.com/?utm_source=mine', 'Mine')),
          line(link('mailto:noor@example.com')),
        ],
      },
    ]),
    utm: { source: 'news & more', campaign: 'spring', term: ' ' },
  };
  const tags = 'utm_source=news%20%26%20more&utm_campaign=spring';
  const linksOf = (html: string) =>
    [...html.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)].map(([, link]) =>
      sure(link).replaceAll('&#38;', '&'),
    );
  const expected = [
    `https://example.com/?a=1&${tags}#top`,
    `https://example.com?${tags}`,
    'https://example.com/?utm_source=mine&utm_campaign=spring',
    'mailto:noor@example.com',
  ];
  const { html, plain } = await render(content);
  expect(linksOf(fillHtml(html, {}))).toEqual(expected);
  expect(fill(plain, {})).toBe(
    `Join: ${expected[0]}\n\n${expected[1]}\n\nMine (${expected[2]})\n\n${expected[3]}`,
  );
  // The code itself has the links as someone wrote them.
  const mjml = await toMjml(content);
  expect(mjml).not.toContain('utm_campaign');
  expect(linksOf(fillHtml((await render({ ...content, mjml })).html, {}))).toEqual(expected);
});

test('every link to a website has its own place, the same in the HTML and the plain text', async () => {
  const utm = { source: 'news', term: ' ' };
  const linked = (words: string) => ({ ...text(words), link: 'https://example.com' });
  const content = {
    ...email([
      { id: 'a', type: 'text', lines: [line(linked('One'), text(' '), firstName('you'))] },
      {
        id: 'b',
        type: 'text',
        lines: [line(linked('Two')), line({ ...linked('Six'), link: 'tel:6' })],
      },
      { id: 'c', type: 'button', text: [text('Join')], link: 'https://example.com/join?a=1' },
    ]),
    utm,
  };
  const linksIn = (pieces: Pieces) =>
    pieces.filter((piece) => typeof piece === 'object' && 'address' in piece);
  const { html, plain } = await render(content);
  const links = [
    { number: 1, address: ['https://example.com'], utm: { source: 'news' } },
    { number: 2, address: ['https://example.com'], utm: { source: 'news' } },
    { number: 3, address: ['https://example.com/join?a=1'], utm: { source: 'news' } },
  ];
  expect(linksIn(html)).toEqual(links);
  expect(linksIn(plain)).toEqual(links);
  // So nothing in between knows where a link goes.
  expect(JSON.stringify(html.filter((piece) => typeof piece === 'string'))).not.toContain('utm_');

  const mjml =
    '<mjml><mj-body><mj-raw><a href="https://example.com/{{contact:first_name|you}}?b=2">Go</a></mj-raw></mj-body></mjml>';
  const code = await render({ ...content, mjml });
  expect(linksIn(code.html)).toEqual([
    {
      number: 1,
      address: ['https://example.com/', { field: 'contact:first_name', fallback: 'you' }, '?b=2'],
      utm: { source: 'news' },
    },
  ]);
  expect(linksIn(code.plain)).toEqual(linksIn(code.html));
  // A name cannot change where a link goes.
  expect(fill(code.plain, { 'contact:first_name': '../x?y=&#1' })).toBe(
    'Go (https://example.com/..%2Fx%3Fy%3D%26%231?b=2&utm_source=news)',
  );
});

test('a version from before links had their own place still works', () => {
  const old = [
    '<a href="https://example.com?utm_source=news">',
    { field: 'contact:first_name', fallback: 'you' },
    '</a>',
  ] as Pieces;
  expect(fillHtml(old, { 'contact:first_name': '<Ada>' })).toBe(
    '<a href="https://example.com?utm_source=news">&#60;Ada&#62;</a>',
  );
});

test('a reply-to address has to be a whole address, or nothing', () => {
  const problems = (replyTo?: string) =>
    findProblems({ ...email([{ id: 'a', type: 'line' }]), replyTo });
  for (const good of [undefined, '', ' ', 'noor@example.com']) {
    expect(problems(good)).toEqual([]);
  }
  for (const bad of [
    'noor',
    'noor@example',
    'a@example.com, b@example.com',
    'Noor <a@example.com>',
  ]) {
    expect(problems(bad)).toEqual([{ at: 'replyTo', problem: 'address' }]);
  }
});

test('UTM tags also come behind links in code that someone wrote in another way', async () => {
  const { html, plain } = await render({
    ...email([]),
    utm: { source: 'news' },
    mjml: `<mjml><mj-body><mj-raw>
      <a class='x > y' href='https://example.com/one'>One</a>
      <a href=https://example.com/two?a=1&amp;b=2#top>Two</a>
      <A HREF = "https://example.com/three?name={{contact:first_name|friend}}">Three</A>
      <map name="m"><area alt="Four" href="https://example.com/four"></map>
      <a href="{{contact:email}}">Five</a>
      <a href="mailto:{{contact:email}}">Six</a>
      <a href="tel:+31201234567">Seven</a>
      <a href="#top">Eight</a>
      <a data-href="https://example.com/nine">Nine</a>
    </mj-raw></mj-body></mjml>`,
  });
  const made = fillHtml(html, { 'contact:email': 'noor@example.com' }).replaceAll('&#38;', '&');
  for (const link of [
    'href="https://example.com/one?utm_source=news"',
    'href="https://example.com/two?a=1&b=2&utm_source=news#top"',
    '"https://example.com/three?name=friend&utm_source=news"',
    'href="https://example.com/four?utm_source=news"',
    // Not the address of a website, and without a default one.
    'href=""',
    'href="mailto:noor@example.com"',
    'href="tel:+31201234567"',
    'href="#top"',
    'data-href="https://example.com/nine"',
  ]) {
    expect(made).toContain(link);
  }
  expect(fill(plain, {})).toContain('One (https://example.com/one?utm_source=news)');
});

test('a heading holds no links, so nothing there can miss its UTM tags', () => {
  const linked = { type: 'text' as const, text: 'Clay', link: 'https://example.com' };
  const { blocks } = Content.parse(email([{ id: 'a', type: 'heading', text: [linked] }]));
  expect(blocks).toEqual([{ id: 'a', type: 'heading', text: [text('Clay')] }]);
});

test('the whole email has colors and a width', async () => {
  const blocks: Content['blocks'] = [
    { id: 'a', type: 'text', lines: [line(text('Clay'))] },
    {
      id: 'b',
      type: 'columns',
      columns: [1, 1].map((width) => ({ width, blocks: [] })),
    },
  ];
  const plain = await render(email(blocks));
  expect(await render({ ...email(blocks), style: {} })).toEqual(plain);
  const { html } = await render({
    ...email(blocks),
    style: { background: '#f1e7ea', contentBackground: '#fffaf5', width: 480 },
  });
  const made = fillHtml(html, {});
  expect(made).toContain('background-color:#f1e7ea');
  // Every section has the color of the content.
  expect(sure(made.match(/max-width:480px/g)).length).toBeGreaterThanOrEqual(2);
  expect(made.match(/background-color:#fffaf5;margin/g)).toHaveLength(2);
  expect(made).not.toContain('600px');
  // Only the background: the content stays white.
  const around = await render({ ...email(blocks), style: { background: '#f1e7ea' } });
  expect(fillHtml(around.html, {})).toContain('background-color:#ffffff;margin');
});

test('a color or a width that is not one is refused', () => {
  const good = (style: object) => Content.safeParse({ ...email([]), style }).success;
  expect(good({ background: '#7a1f45', width: 320 })).toBe(true);
  for (const background of ['Red', '#fff', '#7a1f45;x', '#7a1f45"', 'url(x)']) {
    expect(good({ background })).toBe(false);
  }
  for (const width of [319, 901, 600.5, '600']) {
    expect(good({ width })).toBe(false);
  }
});

test('a button is only as wide as the email when someone chooses it', async () => {
  const button = (style?: { width: 'full' }): Content =>
    email([{ id: 'a', type: 'button', text: [text('Join')], link: 'https://example.com', style }]);
  const htmlOf = async (content: Content) => fillHtml((await render(content)).html, {});
  const normal = await htmlOf(button());
  expect(normal).toMatch(/<a\s+href="https:\/\/example\.com" style="display:inline-block/);
  const wide = await htmlOf(button({ width: 'full' }));
  expect(wide).toMatch(/border-collapse:\s*separate;\s*width:\s*100%/);
  // The whole button is the link, and not only its text.
  expect(wide).toMatch(/<a\s+href="https:\/\/example\.com"[^>]*display:\s*block/);
  // The code has it too.
  const mjml = await toMjml(button({ width: 'full' }));
  expect(await htmlOf({ ...button(), mjml })).toMatch(/<a\s+href[^>]*display:\s*block/);
});

test('words have a line under or through them, and a color of the theme or their own', async () => {
  const link = 'https://example.com';
  const blocks: Block[] = [
    {
      ...{ id: 'a', type: 'text' },
      lines: [
        line(
          { ...text('one'), underline: true, bold: true, color: '#00aa00' },
          { ...text('two'), strike: true },
          { ...text('three'), color: 'line' },
          { ...text('four'), color: 'gone' },
          { ...text('five'), color: '#0000aa', link },
        ),
      ],
    },
  ];
  const { html, plain } = await render(email(blocks));
  const own = sure(ownLook.colors.find(({ key }) => key === 'line')).value;
  expect(fillHtml(html, {})).toContain(
    [
      '<span style="color:#00aa00"><strong><u>one</u></strong></span><s>two</s>',
      `<span style="color:${own}">three</span>four`,
      `<a href="${link}" style="color:inherit"><span style="color:#0000aa">five</span></a>`,
    ].join(''),
  );
  expect(fill(plain, {})).toContain('onetwothreefourfive (https://example.com)');
});
