/**
 * @file lint-staged configuration, which the pre-commit hook runs.
 *
 * Formats and lints only the files in the commit, and adds the fixes to it. What can't be fixed
 * stops the commit. Changes that aren't staged are set aside while it runs.
 * @see https://github.com/lint-staged/lint-staged
 */

/**
 * The commands for each type of file. Each gets the paths of the staged files.
 *
 * @type {import('lint-staged').Configuration}
 */
const config = {
  /** Prettier runs inside ESLint and Stylelint. */
  '*.{js,jsx,mjs,cjs,ts,tsx,mts,cts,astro}':
    'eslint --fix --max-warnings=0 --no-warn-ignored --pass-on-unpruned-suppressions',
  '*.css': 'stylelint --fix --allow-empty-input --max-warnings=0',
  '*.{json,jsonc,json5,md,mdx,yml,yaml,html}': 'prettier --write --ignore-unknown',
};

export default config;
