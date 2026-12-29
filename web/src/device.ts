const browsers: [RegExp, string][] = [
  // Most browsers also call themselves Chrome or Safari, so those go last.
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\//, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/(Firefox|FxiOS)\//, 'Firefox'],
  [/(Chrome|CriOS)\//, 'Chrome'],
  [/Safari\//, 'Safari'],
];

const systems: [RegExp, string][] = [
  [/iPhone/, 'iPhone'],
  [/iPad/, 'iPad'],
  [/Android/, 'Android'],
  [/Windows/, 'Windows'],
  [/Mac OS X/, 'Mac'],
  [/CrOS/, 'ChromeOS'],
  [/Linux/, 'Linux'],
];

/** What a browser says about itself, as far as people can use it. */
export function readDevice(userAgent: string | null) {
  const find = (known: [RegExp, string][]) =>
    known.find(([pattern]) => pattern.test(userAgent ?? ''))?.[1];
  const system = find(systems);
  return { browser: find(browsers), system, phone: /iPhone|Android/.test(system ?? '') };
}

/** For the names of keys. */
export const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent);
export const altKey = isMac ? '⌥' : 'Alt';
/** Cmd or Ctrl with a letter: what to show, and what a screen reader gets. */
export const withMod = (letter: string, shift = false) => ({
  keys: isMac ? `${shift ? '⇧' : ''}⌘${letter}` : `Ctrl+${shift ? 'Shift+' : ''}${letter}`,
  'aria-keyshortcuts': `${isMac ? 'Meta' : 'Control'}+${shift ? 'Shift+' : ''}${letter}`,
});
