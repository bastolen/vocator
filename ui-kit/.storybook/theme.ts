import { create } from 'storybook/theming';

const shared = {
  brandTitle: 'Vocator UI kit',
  fontBase: "'Hanken Grotesk Variable', system-ui, sans-serif",
};

/** Storybook's own menus and pages, in Vocator's colours. */
export const light = create({
  ...shared,
  base: 'light',
  colorPrimary: '#8e1b4f',
  colorSecondary: '#8e1b4f',
  appBg: '#f8f4f6',
  appBorderColor: '#ebe1e5',
  textColor: '#2a0718',
});

export const dark = create({
  ...shared,
  base: 'dark',
  colorPrimary: '#f8cfc6',
  colorSecondary: '#a93a6c',
  appBg: '#22121a',
  appContentBg: '#170a10',
  appPreviewBg: '#170a10',
  barBg: '#170a10',
  appBorderColor: '#3a2630',
  textColor: '#fbefec',
});
