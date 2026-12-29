import { useWords } from '@vocator/ui-kit';

import { words } from './words.ts';

/** The name of a role. The administrator role comes with Vocator, so its name is translated. */
export function useRoleName() {
  const text = useWords(words);
  return (role: { name: string; admin: boolean }) => (role.admin ? text.administrator : role.name);
}
