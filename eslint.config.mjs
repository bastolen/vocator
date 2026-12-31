/**
 * @file ESLint configuration for Vocator.
 *
 * The Airbnb style guide with its TypeScript and React rules, imports in order, checks on comments
 * and Tailwind classes, and Prettier as an ESLint rule, so `eslint --fix` also formats files.
 *
 * @see https://eslint-airbnb-extended.nishargshah.dev
 */
import js from '@eslint/js';
import comments from '@eslint-community/eslint-plugin-eslint-comments/configs';
import { defineConfig, globalIgnores } from 'eslint/config';
import { configs, plugins } from 'eslint-config-airbnb-extended';
import { rules as prettierConfigRules } from 'eslint-config-prettier';
import astro from 'eslint-plugin-astro';
import betterTailwind from 'eslint-plugin-better-tailwindcss';
import jsdoc from 'eslint-plugin-jsdoc';
import prettierPlugin from 'eslint-plugin-prettier';
import globals from 'globals';

import logicComments from './eslint.logic-comments.mjs';

const SCRIPTS = ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'];
const TYPESCRIPT = ['**/*.{ts,tsx,mts,cts}'];

/** Builds, installed plugins and other checkouts of the repository. */
const ignoreConfig = globalIgnores([
  '**/dist/**',
  '**/.astro/**',
  'plugins/**',
  'docker/**',
  '.local/**',
  '.claude/worktrees/**',
]);

/** ESLint's recommended rules plus Airbnb's rules for JavaScript, React and TypeScript. */
const airbnbConfig = [
  { name: 'js/config', ...js.configs.recommended },
  plugins.stylistic,
  plugins.importX,
  ...configs.base.recommended,
  plugins.react,
  plugins.reactHooks,
  plugins.reactA11y,
  ...configs.react.recommended,
  plugins.typescriptEslint,
  ...configs.base.typescript,
  ...configs.react.typescript,
];

/** Astro's rules and its accessibility checks. Their scripts are TypeScript, without type information. */
const astroConfig = [
  ...astro.configs.recommended,
  ...astro.configs['jsx-a11y-strict'],
  {
    name: 'vocator/astro',
    files: ['**/*.astro'],
    languageOptions: {
      parserOptions: {
        parser: plugins.typescriptEslint.languageOptions?.parser,
        extraFileExtensions: ['.astro'],
      },
    },
  },
  {
    name: 'vocator/astro-scripts',
    files: ['**/*.astro/*.ts', '**/*.astro/*.js'],
    languageOptions: { parserOptions: { projectService: false, project: false } },
  },
];

/** Airbnb's `no-restricted-syntax` without its ban on `for…of`, which only mattered for old browsers. */
const restrictedSyntax = configs.base.recommended
  .find((config) => config.rules?.['no-restricted-syntax'])
  .rules['no-restricted-syntax'].slice(1)
  .filter((entry) => (typeof entry === 'string' ? entry : entry.selector) !== 'ForOfStatement');

/** Configs that no tsconfig.json has, because nothing imports them. */
const untypedConfig = [
  {
    name: 'vocator/outside-tsconfig',
    files: TYPESCRIPT,
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            'vitest.config.ts',
            'ui-kit/.storybook/main.ts',
            'ui-kit/.storybook/manager.ts',
            'ui-kit/.storybook/test-look.ts',
          ],
        },
      },
    },
  },
];

/** What Vocator does differently from Airbnb, or more strictly. */
const projectConfig = [
  {
    name: 'vocator/language',
    files: SCRIPTS,
    rules: {
      'no-restricted-syntax': ['error', ...restrictedSyntax],
      /** The command line and the server report to the terminal. */
      'no-console': 'off',
      /** `void` also says that a function doesn't return what it calls. */
      'no-void': 'off',
      'prefer-arrow-callback': ['error', { allowNamedFunctions: true }],
    },
  },
  {
    name: 'vocator/typescript',
    files: TYPESCRIPT,
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      /** Every promise is awaited or handled. `void` marks one that reports its own errors. */
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { attributes: false, properties: false } },
      ],
      /** `const { left, ...rest }` is how an object loses a property. */
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          ignoreRestSiblings: true,
          varsIgnorePattern: '^_',
          argsIgnorePattern: '^_',
          enableAutofixRemoval: { imports: true },
        },
      ],
      /** Its fix also removes assertions that make a type wider, which are needed. */
      '@typescript-eslint/no-unnecessary-type-assertion': 'off',
      /** TypeScript already knows when a `switch` misses a case. */
      'default-case': 'off',
    },
  },
  {
    name: 'vocator/imports',
    files: SCRIPTS,
    rules: {
      'import-x/prefer-default-export': 'off',
      /** Node.js runs the TypeScript files as they are, so an import has the whole file name. */
      'import-x/extensions': 'off',
      'import-x/no-useless-path-segments': 'off',
      /** The pages share some files of the server, which the server's package doesn't export. */
      'import-x/no-relative-packages': 'off',
      /** Astro's virtual modules aren't files. */
      'import-x/no-unresolved': ['error', { ignore: ['^astro:'] }],
      /** Packages of the workspace itself come after those of others. */
      'import-x/order': [
        'error',
        {
          groups: ['builtin', 'external', 'internal', ['parent', 'sibling', 'index']],
          pathGroups: [{ pattern: '@vocator/**', group: 'internal' }],
          pathGroupsExcludedImportTypes: ['builtin'],
          'newlines-between': 'always',
          alphabetize: { order: 'asc', caseInsensitive: true },
        },
      ],
    },
  },
  {
    name: 'vocator/development-packages',
    /** Everything but the server and the plugin kit is built, so it needs no packages later. */
    files: ['*.config.{mjs,ts}', '{web,ui-kit,emails,docs,website,examples}/**/*.{js,mjs,ts,tsx}'],
    rules: { 'import-x/no-extraneous-dependencies': ['error', { devDependencies: true }] },
  },
  {
    name: 'vocator/tests',
    /** Vitest is a package of the whole repository, not of the server. */
    files: ['**/*.test.{ts,tsx}', 'server/src/testing*.ts'],
    rules: {
      'import-x/no-extraneous-dependencies': 'off',
      /** A test looks at what a component has now. */
      'react-hooks/globals': 'off',
      /** The tests check that such an address is refused. */
      'no-script-url': 'off',
    },
  },
  {
    name: 'vocator/react',
    files: SCRIPTS,
    settings: { react: { version: '19' } },
    rules: {
      /** The compiler imports what JSX needs. */
      'react/react-in-jsx-scope': 'off',
      'react/no-danger': 'error',
      /** TypeScript checks the props. */
      'react/prop-types': 'off',
      'react/no-unused-prop-types': 'off',
      'react/require-default-props': 'off',
      'react/no-unstable-nested-components': ['error', { allowAsProps: true }],
      'react/jsx-no-bind': 'off',
      /** A label holds its field, sometimes a few elements deep. */
      'jsx-a11y/label-has-associated-control': ['error', { assert: 'either', depth: 25 }],
      /** A part that scrolls and a block of an email have a name, and get the focus on purpose. */
      'jsx-a11y/no-noninteractive-tabindex': ['error', { tags: [], roles: ['region', 'group'] }],
    },
  },
  {
    name: 'vocator/browser-scripts',
    /** These go into a page as they are, with something of the server or of each other before them. */
    files: ['server/src/form-embed.js', 'server/src/form-run.js', 'server/src/vo.js'],
    languageOptions: {
      globals: { ...globals.browser, runForm: 'writable', isMatch: 'readonly' },
      sourceType: 'script',
    },
    rules: { 'no-unused-vars': ['error', { varsIgnorePattern: '^runForm$' }] },
  },
  {
    name: 'vocator/style',
    /** Airbnb's choices of style that this code doesn't follow. */
    files: SCRIPTS,
    rules: {
      '@typescript-eslint/default-param-last': 'off',
      '@typescript-eslint/naming-convention': 'off',
      '@typescript-eslint/no-loop-func': 'off',
      '@typescript-eslint/no-shadow': 'off',
      '@typescript-eslint/no-use-before-define': 'off',
      'class-methods-use-this': 'off',
      'consistent-return': 'off',
      'func-names': 'off',
      'max-classes-per-file': 'off',
      'no-await-in-loop': 'off',
      'no-bitwise': 'off',
      'no-continue': 'off',
      'no-loop-func': 'off',
      'no-multi-assign': 'off',
      'no-nested-ternary': 'off',
      'no-param-reassign': 'off',
      'no-plusplus': 'off',
      'no-promise-executor-return': 'off',
      'no-restricted-globals': 'off',
      'no-return-assign': 'off',
      'no-shadow': 'off',
      'no-undef-init': 'off',
      'no-underscore-dangle': 'off',
      'no-use-before-define': 'off',
      'react/destructuring-assignment': 'off',
      'react/state-in-constructor': 'off',
    },
  },
  {
    name: 'vocator/browsers',
    files: ['{web,ui-kit}/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'Temporal', message: 'Safari does not have it yet. Use Date.' },
      ],
    },
  },
];

/** Comments are JSDoc where there is one. Only a function with more logic needs a comment. */
const jsdocConfig = [
  { ...jsdoc.configs['flat/recommended-typescript-error'], files: TYPESCRIPT },
  {
    ...jsdoc.configs['flat/recommended-typescript-flavor-error'],
    files: ['**/*.{js,jsx,mjs,cjs}'],
  },
  {
    name: 'vocator/jsdoc',
    files: SCRIPTS,
    rules: {
      'jsdoc/tag-lines': ['error', 'any', { startLines: 1 }],
      'jsdoc/require-jsdoc': 'off',
      'jsdoc/require-param': 'off',
      'jsdoc/require-returns': 'off',
      'jsdoc/require-yields': 'off',
    },
  },
  {
    name: 'vocator/logic-comments',
    files: SCRIPTS,
    ignores: ['**/*.test.{ts,tsx}', '**/*.stories.tsx', 'server/src/testing*.ts'],
    plugins: { vocator: logicComments },
    rules: { 'vocator/comment-logic': 'error' },
  },
];

/** Tailwind classes that don't exist, contradict each other or are there twice. Prettier sorts them. */
const tailwindConfig = [
  {
    name: 'vocator/tailwind',
    files: ['{web,ui-kit,examples}/**/*.{ts,tsx}'],
    plugins: { 'better-tailwindcss': betterTailwind },
    settings: { 'better-tailwindcss': { entryPoint: 'web/src/style.css' } },
    rules: {
      ...betterTailwind.configs['correctness-error'].rules,
      /** Classes of our own CSS, of the content of emails and of Storybook. */
      'better-tailwindcss/no-unknown-classes': [
        'error',
        { ignore: ['slider', 'v-email', 'v-tools', 'sb-unstyled'] },
      ],
      'better-tailwindcss/no-duplicate-classes': 'error',
      'better-tailwindcss/no-deprecated-classes': 'error',
    },
  },
];

/** An `eslint-disable` names its rule and says why, and goes away when it is no longer needed. */
const disableCommentsConfig = [
  comments.recommended,
  {
    name: 'vocator/eslint-comments',
    linterOptions: { reportUnusedDisableDirectives: 'error', reportUnusedInlineConfigs: 'error' },
    rules: {
      '@eslint-community/eslint-comments/require-description': [
        'error',
        { ignore: ['eslint-enable'] },
      ],
      '@eslint-community/eslint-comments/disable-enable-pair': ['error', { allowWholeFile: true }],
    },
  },
];

/** Prettier as an ESLint rule, without the rules that contradict it, and braces around every body. */
const prettierConfig = [
  { name: 'prettier/plugin/config', plugins: { prettier: prettierPlugin } },
  { name: 'prettier/config', rules: { ...prettierConfigRules, 'prettier/prettier': 'error' } },
  { name: 'vocator/braces', rules: { curly: ['error', 'all'] } },
];

export default defineConfig([
  ignoreConfig,
  ...airbnbConfig,
  ...astroConfig,
  ...untypedConfig,
  ...projectConfig,
  ...jsdocConfig,
  ...tailwindConfig,
  ...disableCommentsConfig,
  ...prettierConfig,
]);
