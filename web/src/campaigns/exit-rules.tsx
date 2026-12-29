import { useWords } from '@vocator/ui-kit';

import type { RuleGroup } from '../../../server/src/rules.ts';
import { RulesField } from './rules-field.tsx';
import { campaignWords } from './words.ts';

/** Who leaves the campaign early, wherever they are in it. */
export function ExitRules({
  exits,
  onChange,
}: {
  exits?: RuleGroup;
  onChange: (exits?: RuleGroup) => void;
}) {
  const text = useWords(campaignWords);
  return (
    <RulesField
      {...{ label: text.exits, hint: text.exitsHint, none: text.noExits }}
      {...{ intro: text.exitsText, goneText: text.exitsGoneText, removeLabel: text.removeExits }}
      {...{ rules: exits, onChange }}
    />
  );
}
