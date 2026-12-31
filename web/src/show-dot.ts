import type { Session } from './session.tsx';

declare module './session.tsx' {
  interface Session {
    /** Whether whoever is signed in wants to see Dot. */
    showDot: boolean;
    /** Off in the general settings or in .env wins over what someone wants. */
    dotForEveryone: boolean;
  }
}

export type DotChoice = Pick<Session, 'showDot' | 'dotForEveryone'>;

export const isDotOn = ({ showDot, dotForEveryone }: DotChoice) => dotForEveryone && showDot;
