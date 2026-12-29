/**
 * @file Prettier configuration for Vocator.
 *
 * ESLint and Stylelint run Prettier on code and CSS; `pnpm format` formats every other file type too
 * (JSON, Markdown, YAML).
 * @see https://prettier.io/docs/options
 */

/**
 * Prettier options.
 *
 * @type {import('prettier').Config}
 */
const config = {
  /** The same line length as in .editorconfig. */
  printWidth: 100,
  tabWidth: 2,
  useTabs: false,
  semi: true,
  singleQuote: true,
  jsxSingleQuote: false,
  quoteProps: 'as-needed',
  trailingComma: 'all',
  bracketSpacing: true,
  bracketSameLine: false,
  arrowParens: 'always',
  endOfLine: 'lf',
  /** Astro's components, and Tailwind's class order (the Tailwind plugin must come last). */
  plugins: ['prettier-plugin-astro', 'prettier-plugin-tailwindcss'],
  /** Tailwind with the theme of the UI kit, so its classes sort too. */
  tailwindStylesheet: './web/src/style.css',
  /** Also sort classes passed to this helper of the UI kit. */
  tailwindFunctions: ['cx'],
  overrides: [
    { files: '*.astro', options: { parser: 'astro' } },
    { files: 'ui-kit/**/*', options: { tailwindStylesheet: './ui-kit/.storybook/preview.css' } },
    { files: 'docs/**/*', options: { tailwindStylesheet: './docs/src/style.css' } },
  ],
};

export default config;
