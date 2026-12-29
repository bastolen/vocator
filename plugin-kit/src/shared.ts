/**
 * Modules that a running Vocator hands to plugin screens. Plugins must not bring their
 * own copy: React only works when the whole page uses the same one.
 */
export const sharedModules = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  '@vocator/plugin-kit/screen',
  '@vocator/ui-kit',
];
