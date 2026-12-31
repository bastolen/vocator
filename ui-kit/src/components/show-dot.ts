import { createContext } from 'react';

/**
 * Whether Dot may be there, in Vocator and for whoever looks. Vocator fills it in around all screens,
 * also those of plugins. `Empty` follows it, and the error pages do not.
 */
export const DotContext = createContext(false);
