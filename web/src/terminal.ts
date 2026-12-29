import { createContext, use } from 'react';

/** How someone runs commands on the server of this Vocator, which knows whether it is in Docker. */
export interface Terminal {
  /** What goes in front of the name of a command, such as `pnpm `. */
  start: string;
  /** Restarts Vocator. Nothing when Vocator does not know how. */
  restart: string | null;
}

/** For when the server does not say it. */
export const otherwise: Terminal = { start: 'pnpm ', restart: null };

export const TerminalContext = createContext(otherwise);

/** Gives the whole command for a name such as `segment:update`, ready to copy. */
export function useCommand() {
  const { start } = use(TerminalContext);
  return (name: string) => `${start}${name}`;
}
