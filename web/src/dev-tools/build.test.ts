import { resolve } from 'node:path';

import { build, type Rolldown } from 'vite';
import { expect, test } from 'vitest';

test('a build of the screens has no developer tools', async () => {
  const result = await build({
    root: resolve(import.meta.dirname, '../..'),
    logLevel: 'silent',
    build: { write: false, minify: false },
  });
  const { output } = result as Rolldown.RolldownOutput;
  const code = output.map((part) => ('code' in part ? part.code : String(part.source))).join('\n');
  // It really is the build.
  expect(code.includes('/auth/login')).toBe(true);
  // Not the code itself, which would fill the screen when this goes wrong.
  expect(['dev-tools', 'Developer tools'].filter((words) => code.includes(words))).toEqual([]);
});
