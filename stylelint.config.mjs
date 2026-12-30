/**
 * @file Stylelint configuration for Vocator's CSS.
 *
 * The standard rules, plus the at-rules and functions of Tailwind. Prettier runs as a Stylelint
 * rule, so `stylelint --fix` also formats files.
 * @see https://stylelint.io/user-guide/configure
 */

/**
 * The at-rules of Tailwind that CSS itself doesn't have.
 *
 * @see https://tailwindcss.com/docs/functions-and-directives
 */
const tailwindAtRules = [
  'theme',
  'utility',
  'variant',
  'custom-variant',
  'slot',
  'apply',
  'source',
  'plugin',
  'config',
  'reference',
];

/**
 * Stylelint options.
 *
 * @type {import('stylelint').Config}
 */
const config = {
  extends: ['stylelint-config-standard', 'stylelint-prettier/recommended'],
  ignoreFiles: [
    '**/dist/**',
    '**/node_modules/**',
    'plugins/**',
    'docker/**',
    '.local/**',
    '.claude/worktrees/**',
  ],
  rules: {
    'at-rule-no-unknown': [true, { ignoreAtRules: tailwindAtRules }],
    'nesting-selector-no-missing-scoping-root': [true, { ignoreAtRules: ['custom-variant'] }],
    'function-no-unknown': [true, { ignoreFunctions: ['theme', '--spacing', '--alpha'] }],
    /** Tailwind is imported by name, `@import 'tailwindcss'`, not with `url()`. */
    'import-notation': 'string',
    /** It also reports rules that set different properties, which can't contradict each other. */
    'no-descending-specificity': null,
    /** Tailwind has names such as `--text-title--line-height`. */
    'custom-property-pattern': null,
    /**
     * The style guide is made from the values in theme.css and the comments right above them
     * (ui-kit/docs/tokens.tsx), so those stay as they were written.
     */
    'alpha-value-notation': null,
    'color-hex-length': null,
    'comment-empty-line-before': null,
    'value-keyword-case': null,
  },
};

export default config;
