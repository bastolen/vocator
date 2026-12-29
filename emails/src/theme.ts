/** Colours from the style guide, in light and dark. Email programs do not know CSS variables. */
export const light = {
  background: '#f8f4f6',
  card: '#ffffff',
  text: '#2a0718',
  muted: '#6f4a5a',
  line: '#ebe1e5',
  action: '#8e1b4f',
  onAction: '#ffffff',
};

export const dark: typeof light = {
  background: '#170a10',
  card: '#22121a',
  text: '#fbefec',
  muted: '#ddb2b9',
  line: '#3a2630',
  action: '#fbefec',
  onAction: '#2a0718',
};

export const wine = '#4a0d2b';

// Most email programs only show fonts that the computer has, so these end with common ones.
export const display = "'Ysabeau Office', 'Gill Sans', 'Trebuchet MS', sans-serif";
export const sans = "'Hanken Grotesk', system-ui, 'Helvetica Neue', Arial, sans-serif";

/** For programs that follow the device. The others show the light colours. */
export const darkStyles = `
  @media (prefers-color-scheme: dark) {
    body, body > table > tbody > tr > td { background: ${dark.background} !important }
    .card { background: ${dark.card} !important }
    .text { color: ${dark.text} !important }
    .muted { color: ${dark.muted} !important }
    .line { border-color: ${dark.line} !important }
    .link { color: ${dark.muted} !important }
    .button { background: ${dark.action} !important; color: ${dark.onAction} !important }
  }
  @media (max-width: 480px) {
    .inside { padding: 28px 22px 30px !important }
  }`;
