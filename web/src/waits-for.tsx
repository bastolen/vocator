import { useUser } from '@vocator/plugin-kit/screen';
import { Label, TextLink, useWords } from '@vocator/ui-kit';

import { words } from './words.ts';

/** Says that work waits until someone, or a schedule, runs a command on the server. */
export function WaitsFor({ command }: { command: string }) {
  const text = useWords(words);
  const { may } = useUser();
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-0.5">
      <Label>{text.waiting}</Label>
      <span>
        {text.waitsFor}{' '}
        <code dir="ltr" className="inline-block font-mono text-small">{`vocator ${command}`}</code>
      </span>
      {may('general.view') && <TextLink to="/settings/commands">{text.allCommands}</TextLink>}
    </p>
  );
}
