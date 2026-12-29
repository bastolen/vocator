import { expect, test } from 'vitest';

import { findCssMistake, scopeCss } from './email-css.ts';

const problemOf = (css: string) => findCssMistake(css)?.problem;

test('every rule stays inside the block, and & is the block itself', () => {
  const { inline, head } = scopeCss(
    `& { color: red }
     &.big, a, > p, &:first-child > b + i { margin: 0 auto !important }
     a:hover, & { color: #FFF }
     @media (max-width: 480px) { a, &:hover { color: rgb(0 0 0 / 50%) } }`,
    'v-1',
  );
  expect(inline.split('\n')).toEqual([
    '.v-1 { color: red !important; }',
    '.v-1.big { margin: 0 auto !important; }',
    '.v-1 a { margin: 0 auto !important; }',
    '.v-1>p { margin: 0 auto !important; }',
    '.v-1:first-child>b+i { margin: 0 auto !important; }',
    '.v-1 { color: #FFF !important; }',
  ]);
  expect(head.split('\n')).toEqual([
    '.v-1 a:hover { color: #FFF !important; }',
    '@media (max-width:480px) { .v-1 a { color: rgb(0 0 0/50%) !important; } }',
    '@media (max-width:480px) { .v-1:hover { color: rgb(0 0 0/50%) !important; } }',
  ]);
});

test('CSS that reaches the blocks next to it is refused', () => {
  for (const css of [
    '& + * { color: red }',
    '& ~ div { color: red }',
    '&:hover + * { color: red }',
    '+ a { color: red }',
    '~ a { color: red }',
    '.x & { color: red }',
    'a:not(&) { color: red }',
    '& a, & + b { color: red }',
    '@media print { & + a { color: red } }',
  ]) {
    expect(problemOf(css), css).toBe('outside');
  }
  // `&a` would become another class, and an escape could hide the end of one.
  for (const css of ['&a { color: red }', '&-2 { color: red }', '&& { color: red }']) {
    expect(problemOf(css), css).toBe('code');
  }
  for (const css of ['.a\\:b { color: red }', 'a || b { color: red }', '#a { color: red }']) {
    expect(problemOf(css), css).toBeDefined();
  }
  // Selectors for the whole page only look inside the block.
  expect(scopeCss('body, :root, * { color: red }', 'v').inline).toBe(
    '.v body { color: red !important; }\n.v * { color: red !important; }',
  );
});

test('nothing can be loaded, however it is written', () => {
  for (const css of [
    '@import "https://example.com/a.css";',
    '@import url(https://example.com/a.css);',
    '@IMPORT url(//example.com);',
    '@\\69mport "https://example.com";',
    '@im\\70 ort "https://example.com";',
    '@/**/import "x";a{color:red}',
    '@font-face { font-family: x; src: url(//example.com/x.woff) }',
    'a { background: url(https://example.com/x.png) }',
    'a { background: URL("//example.com") }',
    'a { background: u\\72l(//example.com) }',
    'a { background: \\75 \\72 \\6c (//example.com) }',
    'a { background: url(/**/"//example.com") }',
    'a { background: ur/**/l("//example.com") }',
    'a { background: image-set("//example.com" 1x) }',
    'a { background: -webkit-image-set(url(//example.com) 1x) }',
    'a { background: im\\61ge-set("//example.com" 1x) }',
    'a { background: src("//example.com") }',
    'a { background: \\73rc("//example.com") }',
    'a { background: image("//example.com") }',
    'a { background: cross-fade("//example.com", red) }',
    'a { background: linear-gradient(red, url(//example.com)) }',
    'a { width: expression(alert(1)) }',
    'a { width: something-new("//example.com") }',
    'a { background: attr(title url) }',
    'a { filter: progid:DXImageTransform.Microsoft.AlphaImageLoader(src="//example.com") }',
    // What writes the CSS into the elements replaces variables as text, so this became a url().
    'a { --u: url; background: var(--u)("//example.com") }',
    'a { --u: { b: url(//example.com) } }',
    '@media print { a { background: url(//example.com) } }',
    '@media url(//example.com) { a { color: red } }',
    '@supports (background: url(//example.com)) { a { color: red } }',
    '@namespace url(//example.com);',
  ]) {
    const made = scopeCss(css, 'v');
    expect(made.mistake, css).toBeDefined();
    expect(made.inline + made.head).toBe('');
  }
  expect(problemOf('a { background: u\\72l(x) }')).toBe('load');
  expect(problemOf('@\\69mport "x";')).toBe('load');
});

test('nothing ends the style element, the rule or the attribute too early', () => {
  for (const css of [
    '</style><script>alert(1)</script>',
    'a { color: red } </style>',
    'a { color: </style> }',
    'a } b { color: red }',
    '<!-- a { color: red } -->',
    '@media print { } } a { color: red }',
    'a[b=</style>] { color: red }',
    '@media (a: </style>) { a { color: red } }',
  ]) {
    expect(problemOf(css), css).toBeDefined();
  }
  // Texts are allowed, but only with letters that mean nothing to a program that reads them.
  const evil = `</style>"&#39;;background:url(//example.com)}{{email}}/*\\\\`;
  for (const css of [
    `a { font-family: '${evil}' }`,
    `a { color: red" onclick="x }`,
    `a::before { content: '${evil}' }`,
    `a[title='${evil}'] { color: red }`,
  ]) {
    const { inline, head, mistake } = scopeCss(css, 'v');
    expect(mistake).toBeUndefined();
    expect(inline + head).not.toMatch(/[<"&()@]|\/\*|;.*;|\{.*\{/);
  }
  // The same goes for a comment, also one that a program could see as an order.
  expect(scopeCss('/*! juice ignore </style> */ a { color: red /*! x */ }', 'v')).toMatchObject({
    inline: '.v a { color: red !important; }',
    head: '',
  });
});

test('a mistake says on which line it is', () => {
  expect(findCssMistake('a { color: red }')).toBeUndefined();
  expect(findCssMistake('')).toBeUndefined();
  expect(findCssMistake('a {\n  color: red;\n  background: url(x);\n}')).toEqual({
    ...{ line: 3, problem: 'load', detail: 'url()' },
  });
  expect(findCssMistake('a { color: red }\n\nb { color red }')).toMatchObject({
    ...{ line: 3, problem: 'code' },
  });
  expect(findCssMistake('a { color: red }\n@font-face { src: x }')).toMatchObject({
    ...{ line: 2, problem: 'load', detail: '@font-face' },
  });
  for (const css of [
    '@keyframes x { from { color: red } }',
    'a { & b { color: red } }',
    'a { position: fixed }',
    'a { position: Sticky }',
    '#top { color: red }',
  ]) {
    expect(problemOf(css), css).toBe('unsupported');
  }
});

test('brackets without an end are a mistake and no crash', () => {
  for (const css of [
    `a { width: ${'calc('.repeat(2000)}`,
    `${':is('.repeat(2500)}a`,
    '('.repeat(10_000),
    '{'.repeat(10_000),
    `@media ${'('.repeat(9000)}`,
    'a{'.repeat(5000),
  ]) {
    expect(() => scopeCss(css, 'v')).not.toThrow();
  }
});

test('styles also go to the place where MJML has them', () => {
  const homes = [
    { props: /^color$/, ways: [['text', ' > div'] as [string, string]] },
    { props: /^padding/, ways: [['column', ' > table'] as [string, string]], moves: true },
  ];
  const css = '& { color: red; padding: 1px }';
  expect(scopeCss(css, 'v', { homes, kind: 'text' }).inline.split('\n')).toEqual([
    '.v > div { color: red !important; }',
    '.v { color: red !important; padding: 1px !important; }',
  ]);
  expect(scopeCss(css, 'v', { homes, kind: 'column' }).inline.split('\n')).toEqual([
    '.v > table { padding: 1px !important; }',
    '.v { color: red !important; }',
  ]);
  // A class of a theme can be on any kind of block.
  expect(scopeCss('.promo { padding: 1px }', 'v', { homes }).inline.split('\n')).toEqual([
    '.v .promo.v-column > table { padding: 1px !important; }',
    '.v .promo:not(.v-column) { padding: 1px !important; }',
  ]);
  expect(scopeCss('p { padding: 1px }', 'v', { homes }).inline).toBe(
    '.v p { padding: 1px !important; }',
  );
});

test('a relative font size of the block becomes pixels', () => {
  const made = scopeCss('& { font-size: 1.5em } p { font-size: 1.5em }', 'v', { fontSize: 20 });
  expect(made.inline).toContain('.v { font-size: 30px !important; }');
  expect(made.inline).toContain('.v p { font-size: 1.5em !important; }');
  expect(scopeCss('& { font-size: 50% }', 'v', { fontSize: 20 }).inline).toContain('10px');
});

test('a higher weight wins from more classes, in the elements and at the top', () => {
  const { weight } = scopeCss('.a.b p.c:first-child { color: red }', 'v-email');
  expect(weight).toBe(5);
  const { inline, head } = scopeCss('a, a:hover { color: red }', 'v-1', { weight: 3 });
  expect(inline).toBe('.v-1[class][class] a { color: red !important; }');
  expect(head).toBe('.v-1.v-1.v-1 a:hover { color: red !important; }');
});
