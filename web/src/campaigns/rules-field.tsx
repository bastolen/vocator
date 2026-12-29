import { UsersThreeIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { Button, useWords } from '@vocator/ui-kit';

import type { RuleGroup } from '../../../server/src/rules.ts';
import { RulesDialog } from '../segments/rules-dialog.tsx';
import { sure } from '../sure.ts';
import { useSayWho } from './path-fields.tsx';
import { campaignWords } from './words.ts';

/** Always the same list, so nothing is worked out again. */
const noAnswers: [] = [];

/** Rules about a contact in a panel. Someone changes them in a dialog. */
export function RulesField({
  label,
  hint,
  none,
  intro,
  goneText,
  removeLabel,
  rules,
  onChange,
}: {
  label: string;
  hint: string;
  /** What it says without rules. */
  none: string;
  /** At the top of the dialog. */
  intro: string;
  goneText: string;
  /** Only when it also works without rules. */
  removeLabel?: string;
  rules?: RuleGroup;
  onChange: (rules?: RuleGroup) => void;
}) {
  const text = useWords(campaignWords);
  const { about, say } = useSayWho(noAnswers);
  const [isOpen, setIsOpen] = useState(false);
  const has = Boolean(rules?.rules.length);
  function save(rules?: RuleGroup) {
    setIsOpen(false);
    onChange(rules);
  }
  return (
    <div role="group" aria-label={label} className="flex flex-col items-start gap-2">
      <div>
        <p className="font-semibold">{label}</p>
        <p className="text-small text-text-muted">{hint}</p>
      </div>
      <p className="wrap-anywhere">{has ? (say?.(sure(rules)) ?? ' ') : none}</p>
      <Button
        type="button"
        kind="second"
        size="small"
        icon={UsersThreeIcon}
        className="max-sm:h-11"
        disabled={!about}
        onClick={() => setIsOpen(true)}
      >
        {has ? text.changeWho : text.chooseWho}
      </Button>
      {isOpen && about && (
        <RulesDialog
          title={label}
          intro={intro}
          value={rules}
          about={about}
          goneText={goneText}
          remove={has && removeLabel ? { label: removeLabel, onRemove: () => save() } : undefined}
          onClose={() => setIsOpen(false)}
          onSave={save}
        />
      )}
    </div>
  );
}
