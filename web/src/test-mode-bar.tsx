import { FlaskIcon } from '@phosphor-icons/react';

import { useUser } from '@vocator/plugin-kit/screen';
import { Glyph, TextLink, useWords } from '@vocator/ui-kit';

import { words } from './words.ts';

/** Above every screen while test mode is on. Nobody can close it, so nobody wonders where an email is. */
export function TestModeBar() {
  const text = useWords(words);
  const { admin } = useUser();
  return (
    <aside
      aria-label={text.testMode}
      className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-warning-tint px-4 py-2 text-small text-on-warning-tint forced-colors:border-b"
    >
      <Glyph icon={FlaskIcon} size={18} />
      <span className="font-semibold">{text.testModeBar}</span>
      {admin && <TextLink to="/settings/email/test-mode">{text.toTestMode}</TextLink>}
    </aside>
  );
}
