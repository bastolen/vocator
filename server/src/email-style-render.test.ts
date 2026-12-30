import { readFile } from 'node:fs/promises';

import { expect, test } from 'vitest';

import { Content, type Block, type Leaf, type Part } from './email-content.ts';
import { fillHtml, findMistake, mostHeadCss, render, toMjml, type Look } from './email-render.ts';
import { ownLook, type EmailStyle, type Style } from './email-style.ts';
import { emails } from './fixtures/emails-without-style.ts';
import { sure } from './sure.ts';

const words = (text: string, more = {}): Part => ({ type: 'text', text, ...more });
const link = 'https://example.com';
const leaf = {
  heading: (style?: Style, id = 'h'): Leaf => ({
    id,
    type: 'heading',
    text: [words('Head')],
    style,
  }),
  text: (style?: Style, id = 't'): Leaf => ({
    ...{ id, type: 'text', style },
    lines: [{ text: [words('Text '), words('link', { link })] }],
  }),
  list: (style?: Style, id = 'i'): Leaf => ({
    ...{ id, type: 'list', style, ordered: true },
    items: [{ text: [words('Item '), words('link', { link })] }, { text: [], level: 1 }],
  }),
  button: (style?: Style, id = 'b'): Leaf => ({
    ...{ id, type: 'button', text: [words('Go')], link, style },
  }),
  line: (style?: Style, id = 'l'): Leaf => ({ id, type: 'line', style }),
};
const row = (blocks: Leaf[], column?: Style, style?: Style): Block => ({
  ...{ id: 'row', type: 'columns', style },
  columns: [
    { width: 1, style: column, blocks },
    { width: 1, blocks: [] },
  ],
});
const email = (blocks: Block[], style?: EmailStyle, subject = 'Hello') =>
  Content.parse({ format: 3, subject: [words(subject)], preview: [], blocks, style });
const htmlOf = async (content: Content, look?: Look) =>
  fillHtml((await render(content, look)).html, {});
const plain = (style: string) => style.replace(/([:;]) +/g, '$1');
/** The style of the element that a pattern finds, without the spaces that differ. */
function styleOf(html: string, element: RegExp) {
  const tag = html.match(new RegExp(`<${element.source}`))?.[0];
  expect(tag, `${element}`).toBeDefined();
  return plain(sure(sure(sure(tag).match(/style="([^"]*)"/))[1]));
}
const tags = {
  /** The box around the words of a text or heading. */
  text: /div\s+style="font-family[^>]*>(?=<p|<h|<ol)/,
  link: /a href="[^>]*>link/,
  button: /a\s+href="[^>]*>\s*Go/,
  buttonCell: /td[^>]*role="presentation"[^>]*>/,
  line: /p\s+style="border-top[^>]*>/,
};

test('an email without style is exactly the same as before there was style', async () => {
  for (const [name, stored] of Object.entries(emails)) {
    const content = Content.parse(stored);
    const before = await readFile(new URL(`./fixtures/${name}.html`, import.meta.url), 'utf8');
    expect(await htmlOf(content)).toBe(before);
    expect(await htmlOf({ ...content, style: {} })).toBe(before);
    const empty = content.blocks.map((block) => ({ ...block, style: {} }) as Block);
    expect(await htmlOf({ ...content, blocks: empty })).toBe(before);
  }
});

test('a heading and a quote have their size where Outlook on Windows looks for it', async () => {
  const style = { fontSize: 30, lineHeight: 2, color: '#aa0000' };
  const quote = { id: 'q', type: 'quote', style, lines: [{ text: [words('Fun')] }] } as Leaf;
  const html = await htmlOf(email([leaf.heading(style), quote]));
  expect(styleOf(html, /h1 [^>]*>/)).toContain('font-size:30px;line-height:60px');
  const cell = styleOf(html, /td align="left" style="border-left[^>]*>/);
  expect(cell).toMatch(/font-family:.*font-size:30px.*color:#aa0000.*line-height:60px/);
});

test('every option of a text and a heading is in the HTML', async () => {
  const style: Style = {
    ...{ color: '#aa0000', background: '#00aa00', font: 'georgia', fontSize: 21, lineHeight: 2 },
    ...{ letterSpacing: 1.5, bold: true, italic: true, underline: true, uppercase: true },
    ...{ linkColor: '#0000aa', padding: { top: 1, end: 2, bottom: 3, start: 4 } },
  };
  for (const type of ['text', 'list', 'heading'] as const) {
    const html = await htmlOf(email([leaf[type](style)]));
    const made = styleOf(html, tags.text);
    for (const part of [
      ...['color:#aa0000', 'font-family:Georgia, Times, serif', 'font-size:21px'],
      ...['line-height:42px', 'letter-spacing:1.5px', 'font-style:italic'],
      ...['text-decoration:underline', 'text-transform:uppercase'],
    ]) {
      expect(made, type).toContain(part);
    }
    expect(html).toContain('style="background:#00aa00;font-size:0px;padding:1px 2px 3px 4px;');
    if (type !== 'heading') {
      expect(made).toContain('font-weight:700');
      expect(styleOf(html, tags.link)).toBe('color:#0000aa');
    }
  }
  // A heading is bold by itself, so that has to be turned off in two places.
  const light = await htmlOf(email([leaf.heading({ bold: false })]));
  expect(styleOf(light, tags.text)).toContain('font-weight:400');
  expect(light).toMatch(/<h1 style="[^"]*;font-weight:400"/);
});

test('a list looks like a text in the same column, but always starts at the start', async () => {
  const column: Style = { color: '#ff0000', fontSize: 20, align: 'center' };
  const looks = await Promise.all(
    [leaf.text(), leaf.list()].map(async (block) =>
      styleOf(await htmlOf(email([row([block], column)])), tags.text),
    ),
  );
  expect(looks[0]).toContain('font-size:20px;line-height:31px;text-align:center;color:#ff0000');
  expect(looks[1]).toBe(sure(looks[0]).replace('center', 'left'));
  const css = '& { color: #aa0000 } li { margin: 9px } a { color: #0000aa }';
  const html = plain(await htmlOf(email([leaf.list({ css, align: 'end' }), leaf.list()])));
  expect(styleOf(html, tags.text)).toContain('color:#aa0000');
  expect(html).not.toContain('text-align:right');
  expect(html.match(/<li style="margin:9px;"/g)).toHaveLength(2);
  expect(html.match(/<a [^>]*color:#0000aa/g)).toHaveLength(1);
});

test('every option of a button and a line is in the HTML', async () => {
  const html = await htmlOf(
    email([
      leaf.button({
        ...{ color: '#aa0000', background: '#00aa00', containerBackground: '#0000aa' },
        ...{ font: 'verdana', fontSize: 20, bold: false, italic: true, underline: true },
        ...{ uppercase: true, letterSpacing: -1, lineHeight: 1.5, width: 200, height: 60 },
        ...{ border: { width: 2, style: 'dashed', color: 'main' }, borderRadius: 12 },
        ...{ padding: { top: 0 }, innerPadding: { start: 30, end: 10 } },
      }),
      leaf.line({
        ...{ border: { width: 3, style: 'dotted', color: '#aa0000' }, width: 120, align: 'end' },
        ...{ background: '#00aa00', padding: { bottom: 40 } },
      }),
    ]),
  );
  const button = styleOf(html, tags.button);
  for (const part of [
    ...['color:#aa0000', 'background:#00aa00', 'font-family:Verdana', 'font-size:20px'],
    ...['font-weight:400', 'font-style:italic', 'text-decoration:underline', 'line-height:150%'],
    ...['text-transform:uppercase', 'letter-spacing:-1px', 'padding:14px 10px 14px 30px'],
    ...['border-radius:12px', 'width:156px'],
  ]) {
    expect(button).toContain(part);
  }
  const cell = styleOf(html, tags.buttonCell);
  expect(cell).toContain('border:2px dashed #1f1f1f;border-radius:12px');
  expect(cell).toContain('height:60px');
  expect(html).toContain('style="background:#0000aa;font-size:0px;padding:0px 25px 10px 25px;');
  const line = styleOf(html, tags.line);
  expect(line).toContain('border-top:dotted 3px #aa0000');
  expect(line).toContain('margin:0px 0px 0px auto;width:120px');
  expect(html).toContain('style="background:#00aa00;font-size:0px;padding:10px 25px 40px 25px;');
  // Smaller than its own padding is no width at all.
  const small = await htmlOf(email([leaf.button({ width: 10 })]));
  expect(styleOf(small, tags.button)).toContain('width:1px');
});

test('columns and the whole email have a box of their own', async () => {
  const html = await htmlOf(
    email(
      [
        row(
          [leaf.text()],
          {
            ...{ background: '#aa0000', padding: { top: 5, start: 6 }, borderRadius: 7 },
            inner: { background: '#00aa00', border: { width: 1, style: 'solid', color: 'line' } },
          },
          {
            ...{ background: '#0000aa', padding: { top: 8 }, gap: 20, verticalAlign: 'middle' },
            ...{ border: { width: 4, style: 'solid', color: 'line' }, borderRadius: 9 },
            reverse: true,
          },
        ),
      ],
      {
        ...{ background: '#eeeeee', contentBackground: '#fffaf5', width: 700, borderRadius: 11 },
        ...{ padding: { start: 12 }, border: { width: 1, style: 'solid', color: '#abcdef' } },
      },
    ),
  );
  const made = plain(html);
  for (const part of [
    ...['background-color:#eeeeee', 'max-width:700px', 'background-color:#fffaf5'],
    ...['border:1px solid #abcdef;border-radius:11px', 'padding:20px 0px 20px 12px'],
    ...['background-color:#0000aa', 'border:4px solid #d9d9d9;border-radius:9px'],
    ...['direction:rtl', 'padding:8px 0px 0px 0px', 'vertical-align:middle'],
    ...['background-color:#aa0000;border-radius:7px', 'padding:5px 0px 0px 6px'],
    ...['background-color:#00aa00;border:1px solid #d9d9d9', 'mj-column-gutter-2-1-'],
  ]) {
    expect(made).toContain(part);
  }
  // The words still go from left to right in columns that are the other way around.
  expect(made).toMatch(/class="mj-column[^>]*direction:ltr/);
});

test('start and end follow the direction of the email', async () => {
  const style: Style = { padding: { start: 1, end: 2 }, align: 'end' };
  const html = async (subject: string) =>
    htmlOf(email([leaf.text(style), leaf.button(style), leaf.line(style)], undefined, subject));
  const left = plain(await html('Hello'));
  expect(left.match(/padding:10px 2px 10px 1px/g)).toHaveLength(3);
  expect(left).toContain('text-align:right');
  const right = plain(await html('مرحبا'));
  expect(right.match(/padding:10px 1px 10px 2px/g)).toHaveLength(3);
  expect(right).toContain('text-align:left');
  expect(right).toContain('margin:0px;width:100%');
});

test('red text in a column reaches the text and the heading, but not the button', async () => {
  const blocks = [leaf.heading(), leaf.text(), leaf.button(), leaf.line()];
  const html = await htmlOf(email([row(blocks, { color: '#ff0000' }), leaf.text()]));
  expect(html.match(/color:#ff0000/g)).toHaveLength(2);
  expect(styleOf(html, tags.link)).toBe('color:inherit');
  expect(styleOf(html, tags.button)).toContain('color:#ffffff');
});

test('a theme changes everything, except what someone chose exactly', async () => {
  const clay: Look = {
    ...ownLook,
    colors: ownLook.colors.map((color) =>
      color.key === 'main' ? { ...color, value: '#7a1f45' } : color,
    ),
    style: { headings: { 1: { color: 'main' } } },
  };
  const content = email([leaf.heading(), leaf.button(), leaf.text({ color: '#123456' })]);
  const html = await htmlOf(content, clay);
  expect(html).toContain('background:#7a1f45');
  expect(html.match(/;color:#7a1f45/g)).toHaveLength(1);
  expect(html).toContain('color:#123456');
  // A name that this theme does not have is no reason to fail.
  const gone = email([leaf.text({ color: 'gone', font: 'gone', background: 'gone' })]);
  expect(await htmlOf(gone, clay)).toBe(await htmlOf(email([leaf.text()]), clay));
});

test('the CSS of a block is in its elements, and only there', async () => {
  const css = '& { color: #aa0000; background: #00aa00 } a { color: #0000aa }';
  const html = await htmlOf(email([leaf.text({ css }), leaf.text()]));
  const [one, other] = html
    .split('<p style')
    .slice(0, 2)
    .concat(sure(html.split('<p style')[2]));
  expect(plain(sure(one))).toContain('color:#aa0000;');
  expect(sure(html.match(/#aa0000/g)).length).toBe(
    sure(sure(html.split('Text ')[0]).match(/#aa0000/g)).length,
  );
  expect(other).toMatch(/<a [^>]*color:\s*#0000aa/);
  expect(html.match(/<a [^>]*color:\s*#0000aa/g)).toHaveLength(1);
  expect(html.match(/<a [^>]*color:\s*inherit/g)).toHaveLength(1);
  // It wins from the options, and from MJML itself.
  const both = await htmlOf(
    email([leaf.button({ color: '#00aa00', css: '& { color: #aa0000 }' })]),
  );
  expect(styleOf(both, tags.button)).toContain('color:#aa0000');
  expect(styleOf(both, tags.button)).not.toContain('#00aa00');
});

test('blocks with the same id never share CSS', async () => {
  const html = await htmlOf(
    email([
      leaf.text({ css: 'a { color: #aa0000 } a:hover { color: #00aa00 }' }, 'same'),
      leaf.text({ css: 'a { font-weight: 700 }' }, 'same'),
      row([leaf.text(undefined, 'same')]),
    ]),
  );
  const links = [...html.matchAll(/<a [^>]*style="([^"]*)"/g)].map(([, style]) =>
    plain(sure(style)),
  );
  expect(links[0]).toContain('#aa0000');
  expect(links[0]).not.toContain('700');
  expect(links[1]).toContain('700');
  expect(links[1]).not.toContain('#aa0000');
  expect(links[2]).toBe('color:inherit');
  const [, hover] = sure(html.match(/\.(v-\d+) a:hover \{ color: #00aa00 !important; \}/));
  expect(html.match(new RegExp(`class="${hover} `, 'g'))).toHaveLength(1);
});

test('the theme comes first, then the options, then the CSS of the block', async () => {
  const look: Look = {
    ...ownLook,
    css: `td.promo.promo, .promo { color: #000001; padding: 1px; background: #000002 }
      .promo p.x.y, .promo p { color: #000003 } .promo a { color: #000004; border-radius: 1px }`,
  };
  const text = async (style: Style) =>
    plain(await htmlOf(email([leaf.text({ classes: ['promo'], ...style })]), look));
  const theme = await text({});
  expect(theme).toMatch(/<p style="[^"]*color:#000003/);
  expect(theme).toMatch(/<td[^>]*class="v-\d+ v-text (v-o\d+ )?promo" style="[^"]*padding:1px/);
  const options = await text({ color: '#00aa00', linkColor: '#0000aa', padding: { top: 9 } });
  expect(options).toMatch(/<p style="[^"]*color:#00aa00/);
  expect(options).toMatch(/<a [^>]*color:#0000aa/);
  expect(options).toContain('padding:9px 25px 10px 25px');
  // What nobody chose is still from the theme.
  expect(options).toMatch(/<td[^>]*style="[^"]*background:#000002/);
  const custom = await text({
    ...{ color: '#00aa00', linkColor: '#0000aa', padding: { top: 9 } },
    css: 'p { color: #aa0000 } & { padding: 3px } a { color: #aa0001 }',
  });
  expect(custom).toMatch(/<p style="[^"]*color:#aa0000/);
  expect(custom).toMatch(/<a [^>]*color:#aa0001/);
  expect(custom).toMatch(/<td[^>]*style="[^"]*padding:3px/);

  const button = plain(
    await htmlOf(
      email([leaf.button({ classes: ['promo'], color: '#00aa00', borderRadius: 20 })]),
      look,
    ),
  );
  expect(styleOf(button, tags.button)).toContain('color:#00aa00');
  expect(styleOf(button, tags.button)).toContain('border-radius:20px');
  // A choice for the whole email or a group is also closer than the theme.
  const inside = email([
    row([leaf.text({ classes: ['promo'] })], { color: '#00aa00', linkColor: '#0000aa' }),
  ]);
  const grouped = plain(await htmlOf(inside, look));
  expect(grouped).toMatch(/<p style="[^"]*color:#00aa00/);
  expect(grouped).toMatch(/<a [^>]*color:#0000aa/);
});

test('a column with CSS of its own has it in the right place', async () => {
  const css = '& { padding: 30px; border: 1px solid red } &:hover { background: blue }';
  const html = plain(
    await htmlOf(email([row([leaf.text()], { padding: { top: 5 }, css }, { css })])),
  );
  expect(html.match(/<td[^>]*style="[^"]*padding:30px/g)).toHaveLength(2);
  expect(html).not.toMatch(/<div[^>]*style="[^"]*padding:30px/);
  expect(html).not.toMatch(/style="[^"]*padding:5px/);
  expect(html).toMatch(/:hover > table > tbody > tr > td \{ background:blue !important;/);
  // The space between columns keeps the color of the row.
  const red = await htmlOf(email([row([], { css: '& { background: #aa0000 }' })]));
  expect(red).toMatch(/<table[^>]*border-collapse: separate/);
  expect(red).not.toMatch(/<div[^>]*#aa0000/);
  expect(red).toMatch(/<td[^>]*background: #aa0000/);
});

test('CSS that is not allowed never gets into an email, also not from the database', async () => {
  const stored = email([leaf.text()], undefined);
  const bad =
    'a { color: #aa0000 } b { background: url(//example.com) } </style><script>x</script>';
  Object.assign(sure(stored.blocks[0]), { style: { css: bad } });
  stored.style = { css: bad };
  const html = await htmlOf(stored, { ...ownLook, css: bad });
  expect(html).not.toMatch(/#aa0000|url\(|<script/);
  expect(html).toContain('Text ');
});

test('a text in CSS cannot leave its attribute', async () => {
  const evil = `"&quot;&#34;&#39;;background:url(//example.com);x:</style><img src=x onerror=x>`;
  const css = `& { font-family: '${evil}'; background-color: '${evil}'; width: '${evil}px' }
    a::before { content: '${evil}' } td { vertical-align: '${evil}' }`;
  for (const block of [leaf.text({ css }), leaf.button({ css })]) {
    const html = await htmlOf(email([block], { css }));
    expect(html).toContain('font-family');
    expect(html).not.toMatch(/<img|url\(/);
    // Every tag is whole: nothing is left when the attributes are gone.
    const tags = sure(html.replace(/<!--[^]*?-->|<style[^]*?<\/style>/g, '').match(/<\w[^>]*>/g));
    for (const tag of tags) {
      expect(tag).toMatch(/^<\w+(\s+[\w:-]+="[^"]*")*\s*\/?>$/);
    }
  }
});

test('braces in a text do not stop CSS from getting into the elements', async () => {
  const css = 'a { color: #aa0000 }';
  const block = leaf.text({ css });
  if (block.type === 'text') {
    sure(block.lines[0]).text.unshift(words('{{ '));
  }
  const after = leaf.text(undefined, 'z');
  if (after.type === 'text') {
    sure(after.lines[0]).text.push(words(' }}'));
  }
  const html = await htmlOf(email([block, after]));
  expect(html).toMatch(/<a [^>]*color:\s*#aa0000/);
  expect(html).toContain('&#123;&#123; ');
});

test('someone who goes on in code gets the same email', async () => {
  const look: Look = { ...ownLook, css: '.promo { color: #000001 } .promo:hover { margin: 0 }' };
  const style: Style = {
    ...{ classes: ['promo'], color: '#00aa00', font: 'times', padding: { start: 3 } },
    css: '& > div { margin: 1px } @media (300px <= width <= 480px) { & { color: red } }',
  };
  const content = email(
    [
      leaf.heading(style),
      leaf.text(style),
      leaf.button({ ...style, width: 'full' }),
      row([leaf.line({ ...style, width: 50 })], style, { ...style, gap: 10 }),
    ],
    { ...style, borderRadius: 5, background: '#eeeeee', width: 500 },
  );
  const code = { ...content, mjml: await toMjml(content, look) };
  expect(await findMistake(code)).toBeUndefined();
  // Lines and the names of signs may differ.
  const same = (html: string) =>
    html.replace(/&#(\d+);|\s+/g, (_, code) => (code ? String.fromCharCode(code) : ''));
  expect(same(await htmlOf(code))).toBe(same(await htmlOf(content, look)));
});

test('a warning comes before Gmail leaves out the CSS', async () => {
  const hover = (count: number) =>
    Array.from(
      { length: count },
      (_, index) => `a:hover { margin: ${index}px; padding: 0 0 0 0; color: #aa0000 }`,
    ).join('\n');
  const blocks = (count: number) =>
    Array.from({ length: 2 }, (_, index) => leaf.text({ css: hover(count) }, `b${index}`));
  expect((await render(email(blocks(10)))).warnings).toEqual([]);
  const { warnings } = await render(email(blocks(120)));
  expect(warnings).toEqual([{ problem: 'head-css', size: expect.any(Number), most: mostHeadCss }]);
  expect(sure(warnings[0]).size).toBeGreaterThan(mostHeadCss);
});

test('CSS that would keep the server busy for minutes is refused', () => {
  const good = (blocks: number, rules: number) =>
    Content.safeParse({
      ...{ format: 3, subject: [], preview: [] },
      blocks: Array.from({ length: blocks }, () => leaf.text({ css: 'a{x:y}'.repeat(rules) })),
    }).success;
  expect(good(3, 100)).toBe(true);
  expect(good(3, 101)).toBe(false);
  expect(good(1, 301)).toBe(false);
});

test('blocks with the same options share the CSS that wins from the theme', async () => {
  const look: Look = { ...ownLook, css: 'p { color: #000001 }' };
  const rules = async (blocks: Leaf[], style?: EmailStyle) =>
    new Set((await toMjml(email(blocks, style), look)).match(/\.v-o\d+(?=\[class\])/g)).size;
  expect(await rules([leaf.text(), leaf.text()])).toBe(0);
  expect(await rules(Array(50).fill(leaf.text()), { color: '#aa0000' })).toBe(1);
  expect(await rules([leaf.text({ color: '#aa0000' }), leaf.text({ color: '#00aa00' })])).toBe(2);
  const many = Array.from({ length: 200 }, (_, index) =>
    leaf.text({ lineHeight: 1 + index / 100 }),
  );
  expect(await rules(many)).toBe(100);
});
