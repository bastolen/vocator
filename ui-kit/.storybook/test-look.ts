import { inject } from 'vitest';

import type { Look } from './preview.tsx';

declare module 'vitest' {
  export interface ProvidedContext {
    look: Look;
  }
}

// `vitest.config.ts` runs every story in several looks. The preview shows this one.
globalThis.testLook = inject('look');
