import type { Atrule, CssNode, Declaration, Rule, Selector } from 'css-tree';
import generate from 'css-tree/generator';
import parse from 'css-tree/parser';
import walk from 'css-tree/walker';

import { sure } from './sure.ts';

/**
 * Checks the CSS of a theme, an email or a block, and keeps it inside. The editor uses this in the
 * browser too. What comes out is written again from what was understood, never copied, so a program
 * that reads CSS in another way cannot find something else in it.
 */

/**
 * How many selectors a theme can have, and all blocks of an email together. Each one is looked up in
 * the whole email, so thousands of them would keep the server busy for minutes.
 */
export const mostSelectors = 300;

export interface CssMistake {
  line: number;
  /**
   * `code` is not CSS, `load` gets something from elsewhere, `outside` reaches further than the
   * block, `unsupported` is CSS that has no place in an email, and `size` is too much of it.
   */
  problem: 'code' | 'load' | 'outside' | 'unsupported' | 'size';
  /** In English. */
  detail: string;
}

/** Where MJML puts a style when that is not on the element with the class. */
export interface Home {
  /** The properties that this is about. */
  props: RegExp;
  /** The way there from the element, for each kind of block: `['text', ' > div']`. */
  ways: [kind: string, way: string][];
  /** Only there, and not on the element itself. */
  moves?: boolean;
}

export interface ScopeOptions {
  /** For how many classes the class counts. The CSS with the highest weight wins. */
  weight?: number;
  /** What `em` and `%` mean for the font size of the block itself, in pixels. */
  fontSize?: number;
  homes?: Home[];
  /** The kind of block that `&` is, when that is known. */
  kind?: string;
}

export interface ScopedCss {
  /** Rules that can be written into the elements. */
  inline: string;
  /** Hover, small screens and what else only works at the top of an email. */
  head: string;
  /** The highest number of classes in a selector. */
  weight: number;
  /** How many selectors someone wrote. */
  selectors: number;
  /** With a mistake, nothing of the CSS is used. */
  mistake?: CssMistake;
}

class Mistake extends Error {
  problem: CssMistake['problem'];

  line: number;

  constructor(problem: CssMistake['problem'], detail: string, node?: CssNode | null, line = 1) {
    super(detail);
    this.problem = problem;
    this.line = node?.loc?.start.line ?? line;
  }
}

const loaders = /^(-[a-z]+-)?(url|src|image|image-set|cross-fade|element)$/i;
/** The only functions. They calculate something and never load it, whatever browsers add later. */
const functions = new RegExp(
  `^(${[
    'rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|calc|min|max|clamp',
    '(repeating-)?(linear|radial|conic)-gradient',
    'cubic-bezier|steps|(translate|scale|skew)[xy]?|rotate|matrix',
    'blur|brightness|contrast|drop-shadow|grayscale|hue-rotate|invert|opacity|saturate|sepia',
  ].join('|')})$`,
  'i',
);
const word = /^[\p{L}\p{N}_-]+$/u;
/** Selectors that also work when the CSS is written into the elements. */
const simple =
  /^(?:[\w\s.*>+~-]|\[[\w-]+(?:[~|^$*]?=[\w-]+)?\]|:(?:(?:first|last|only)-(?:child|of-type)|empty|nth-(?:last-)?(?:child|of-type)\([\w\s+-]+\)|not\(\.[\w-]+\)))*$/;

const textOf = (nodes: CssNode[]) => nodes.map((node) => generate(node)).join('');

/** Only letters, numbers and a few signs stay as they are, so a text never ends too early. */
const quote = (text: string) =>
  `'${text.replace(/[^\p{L}\p{N} _.,-]/gu, (character) => `\\${sure(character.codePointAt(0)).toString(16)} `)}'`;

/** Refuses what can load something from elsewhere, and what this CSS cannot have. */
function checkNode(node: CssNode) {
  switch (node.type) {
    case 'Url':
      throw new Mistake('load', 'url()', node);
    case 'Function': {
      const name = node.name.replace(/\\([\da-f]{1,6})\s?|\\(.)/gi, (_, code, other) =>
        code ? String.fromCodePoint(Math.min(parseInt(code, 16), 0x10ffff)) : other,
      );
      if (loaders.test(name)) {
        throw new Mistake('load', `${name.toLowerCase()}()`, node);
      }
      if (!functions.test(node.name)) {
        throw new Mistake('unsupported', `${node.name}()`, node);
      }
      return;
    }
    case 'Identifier':
    case 'ClassSelector':
    case 'PseudoClassSelector':
    case 'PseudoElementSelector':
      if (!word.test(node.name)) {
        throw new Mistake('unsupported', node.name, node);
      }
      return;
    case 'TypeSelector':
      if (node.name !== '*' && !word.test(node.name)) {
        throw new Mistake('unsupported', node.name, node);
      }
      return;
    case 'Hash':
      if (!word.test(node.value)) {
        throw new Mistake('unsupported', node.value, node);
      }
      return;
    case 'Dimension':
      if (!word.test(node.unit)) {
        throw new Mistake('unsupported', node.unit, node);
      }
      return;
    // Without this, no selector could win from it by its number of classes.
    case 'IdSelector':
      throw new Mistake('unsupported', `#${node.name}`, node);
    case 'Raw':
    case 'CDO':
    case 'CDC':
      throw new Mistake('code', generate(node).slice(0, 40), node);
  }
}

function checkTree(tree: CssNode) {
  walk(tree, (node, item) => {
    checkNode(node);
    // Selectors and values both come out with safe texts.
    if (node.type === 'String' && item) {
      item.data = { type: 'Raw', value: quote(node.value) };
    }
    if (node.type !== 'AttributeSelector') {
      return;
    }
    checkNode(node.name);
    if (node.value?.type === 'Identifier') {
      checkNode(node.value);
    } else if (node.value) {
      const { value } = node.value;
      node.value = /^[a-z][\w-]*$/i.test(value)
        ? { type: 'Identifier', name: value }
        : ({ type: 'Raw', value: quote(value) } as never);
    }
    // The walk does not have to look at what was just made.
    return walk.skip;
  });
}

interface Target {
  /** What comes behind the class of the block. */
  text: string;
  /** Whether it is the block itself. */
  self: boolean;
  /** Whether it can be an element that has the class of a block. */
  classed: boolean;
}

/** Puts the class in front. Nothing may reach the blocks next to this one. */
function scopeSelector(selector: Selector): Target {
  const nodes = selector.children.toArray();
  const itself = nodes[0]?.type === 'NestingSelector';
  const rest = itself ? nodes.slice(1) : nodes;
  // `&a` would become the class of another block.
  if (itself && (rest[0]?.type === 'TypeSelector' || rest[0]?.type === 'NestingSelector')) {
    throw new Mistake('code', generate(selector), selector);
  }
  walk(selector, (node) => {
    if (node.type === 'NestingSelector' && node !== nodes[0]) {
      throw new Mistake('outside', generate(selector), selector);
    }
    if (node.type === 'Combinator' && !/^[ >+~]$/.test(node.name)) {
      throw new Mistake('unsupported', node.name, selector);
    }
  });
  const steps = rest.filter((node) => node.type === 'Combinator');
  const starts = rest[0]?.type === 'Combinator';
  if ((itself || starts) && /[+~]/.test(steps[0]?.name ?? '')) {
    throw new Mistake('outside', generate(selector), selector);
  }

  const last = rest.slice(rest.findLastIndex((node) => node.type === 'Combinator') + 1);
  return {
    text: `${itself || starts ? '' : ' '}${textOf(rest)}`,
    self: itself && !steps.length,
    classed: !last.some(({ type }) => type === 'TypeSelector' || type === 'PseudoElementSelector'),
  };
}

/** Everything is important, because it has to win from the styles that MJML writes. */
function writeDeclaration(node: Declaration): { name: string; text: string } | undefined {
  const name = node.property.toLowerCase();
  // Variables could be put together into something that this check never saw.
  if (!/^-?[a-z]+(-[a-z\d]+)*$/.test(name)) {
    throw new Mistake('unsupported', node.property, node);
  }
  if (node.important !== true && node.important !== false) {
    throw new Mistake('code', `!${node.important}`, node);
  }
  if (node.value.type !== 'Value') {
    throw new Mistake('code', name, node);
  }
  const value = node.value.children
    .toArray()
    .map((part) => generate(part))
    .join(' ')
    .replace(/ ,/g, ',');
  if (!value) {
    return;
  }
  // Fixed things would cover the screens of Vocator.
  if (name === 'position' && !/^(static|relative|absolute)$/i.test(value)) {
    throw new Mistake('unsupported', `position: ${value}`, node);
  }
  if (!/^[\p{L}\p{N}\s#%.,()+*/'\\_-]*$/u.test(value)) {
    throw new Mistake('code', name, node);
  }
  return { name, text: value };
}

/** Makes CSS that only reaches the element with this class and what is inside it. */
export function scopeCss(css: string, className: string, options: ScopeOptions = {}): ScopedCss {
  const { weight = 1, fontSize, homes = [], kind } = options;
  // What writes the CSS into the elements counts the same class only once, and Gmail does not know
  // attributes at the top of an email.
  const inElements = `.${className}${'[class]'.repeat(weight - 1)}`;
  const atTheTop = `.${className}`.repeat(weight);
  const made = { inline: [] as string[], head: [] as string[] };
  let most = weight;
  let selectors = 0;

  /** The parser closes what is still open at the end, but then something was probably forgotten. */
  function checkEnd({ block, loc }: Rule | Atrule) {
    if (css[sure(sure(block).loc).end.offset - 1] !== '}') {
      throw new Mistake('code', '} is missing', undefined, sure(loc).start.line);
    }
  }

  /**
   * Writes one rule for this email only, on the element that each property belongs to in the HTML.
   */
  function writeRule(rule: Rule, media?: string) {
    if (rule.prelude.type !== 'SelectorList') {
      throw new Mistake('code', generate(rule.prelude), rule);
    }
    checkTree(rule);
    checkEnd(rule);
    const declarations = rule.block.children.toArray().flatMap((node) => {
      if (node.type === 'Comment') {
        return [];
      }
      if (node.type !== 'Declaration') {
        throw new Mistake('unsupported', `${generate(node).split('{')[0]} { }`, node);
      }
      return writeDeclaration(node) ?? [];
    });
    const targets = rule.prelude.children
      .toArray()
      .map((selector) => scopeSelector(selector as Selector));
    selectors += targets.length;
    if (selectors > mostSelectors) {
      throw new Mistake('size', `${mostSelectors}+`, rule);
    }
    if (!declarations.length) {
      return;
    }

    const add = (selector: string, parts: typeof declarations, inPixels: boolean) => {
      if (!parts.length) {
        return;
      }
      most = Math.max(most, sure(`${inElements}${selector}`.match(/[.[]|:+/g)).length);
      const block = `{ ${parts
        .map(({ name, text }) => {
          const [, number, unit] = text.match(/^([\d.]+)(em|%)$/i) ?? [];
          const value =
            inPixels && fontSize && name === 'font-size' && number
              ? `${Math.round(Number(number) * fontSize * (unit === '%' ? 1 : 100)) / 100}px`
              : text;
          return `${name}: ${value} !important;`;
        })
        .join(' ')} }`;
      if (media) {
        made.head.push(`@media ${media} { ${atTheTop}${selector} ${block} }`);
      } else if (simple.test(selector)) {
        made.inline.push(`${inElements}${selector} ${block}`);
      } else {
        made.head.push(`${atTheTop}${selector} ${block}`);
      }
    };

    for (const { text, self, classed } of targets) {
      const known = self ? kind : undefined;
      const useful = classed ? homes : [];
      for (const { props, ways } of useful) {
        const parts = declarations.filter(({ name }) => props.test(name));
        for (const [of, way] of ways) {
          if (!known) {
            add(`${text}.v-${of}${way}`, parts, true);
          } else if (known === of) {
            add(`${text}${way}`, parts, true);
          }
        }
      }
      // What stays on the element itself, for the kinds of blocks where it does not move away.
      const stay = Map.groupBy(declarations, ({ name }) =>
        useful
          .filter(({ props, moves }) => moves && props.test(name))
          .flatMap(({ ways }) => ways.map(([of]) => of))
          .filter((of) => !known || of === known)
          .map((of) => `:not(.v-${of})`)
          .join(''),
      );
      for (const [not, parts] of stay) {
        if (!not || !known) {
          add(`${text}${not}`, parts, classed);
        }
      }
    }
  }

  try {
    // The types leave out the line.
    let wrong: { message: string; line?: number } | undefined;
    const tree = parse(css, {
      positions: true,
      parseCustomProperty: true,
      onParseError: (error) => (wrong ??= error),
    });
    if (wrong) {
      throw new Mistake('code', wrong.message, undefined, wrong.line);
    }
    if (tree.type !== 'StyleSheet') {
      throw new Mistake('code', '');
    }
    for (const node of tree.children.toArray()) {
      if (node.type === 'Comment') {
        continue;
      }
      if (node.type === 'Rule') {
        writeRule(node);
      } else if (node.type !== 'Atrule') {
        throw new Mistake('code', generate(node).slice(0, 40), node);
      } else if (node.name.toLowerCase() !== 'media' || !node.block) {
        const loads = /^(import|font-face)$/i.test(node.name) || node.name.includes('\\');
        throw new Mistake(loads ? 'load' : 'unsupported', `@${node.name}`, node);
      } else {
        if (!node.prelude) {
          throw new Mistake('code', '@media', node);
        }
        checkTree(node.prelude);
        const media = generate(node.prelude).replace(/[<>]=?/g, ' $& ');
        if (!/^[\w\s():.,<>=/-]+$/.test(media)) {
          throw new Mistake('code', '@media', node);
        }
        checkEnd(node);
        for (const rule of node.block.children.toArray()) {
          if (rule.type === 'Comment') {
            continue;
          }
          if (rule.type !== 'Rule') {
            throw new Mistake('unsupported', '@media', rule);
          }
          writeRule(rule, media);
        }
      }
    }
  } catch (error) {
    // Thousands of brackets in each other are too much for the parser. That is a mistake too.
    const { line, problem, message } =
      error instanceof Mistake ? error : new Mistake('code', 'Too many brackets');
    return {
      inline: '',
      head: '',
      weight,
      selectors: 0,
      mistake: { line, problem, detail: message },
    };
  }
  return { inline: made.inline.join('\n'), head: made.head.join('\n'), weight: most, selectors };
}

export const findCssMistake = (css: string) => scopeCss(css, 'v').mistake;
