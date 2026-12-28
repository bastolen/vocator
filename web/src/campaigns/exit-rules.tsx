import { UsersThreeIcon } from '@phosphor-icons/react'
import { Button, useWords } from '@vocator/ui-kit'
import { useState } from 'react'
import type { RuleGroup } from '../../../server/src/rules.ts'
import { RulesDialog } from '../segments/rules-dialog.tsx'
import { useSayWho } from './path-fields.tsx'
import { campaignWords } from './words.ts'

/** Always the same list, so nothing is worked out again. */
const noAnswers: [] = []

/** Who leaves the campaign early, wherever they are in it. */
export function ExitRules({
  exits,
  onChange,
}: {
  exits?: RuleGroup
  onChange: (exits?: RuleGroup) => void
}) {
  const text = useWords(campaignWords)
  const { about, say } = useSayWho(noAnswers)
  const [isOpen, setIsOpen] = useState(false)
  function save(exits?: RuleGroup) {
    setIsOpen(false)
    onChange(exits)
  }
  return (
    <div role="group" aria-label={text.exits} className="flex flex-col items-start gap-2">
      <div>
        <p className="font-semibold">{text.exits}</p>
        <p className="text-small text-text-muted">{text.exitsHint}</p>
      </div>
      <p className="wrap-anywhere">{exits ? (say?.(exits) ?? ' ') : text.noExits}</p>
      <Button
        type="button"
        kind="second"
        size="small"
        icon={UsersThreeIcon}
        className="max-sm:h-11"
        disabled={!about}
        onClick={() => setIsOpen(true)}
      >
        {exits ? text.changeWho : text.chooseWho}
      </Button>
      {isOpen && about && (
        <RulesDialog
          title={text.exits}
          intro={text.exitsText}
          value={exits}
          about={about}
          goneText={text.exitsGoneText}
          remove={exits && { label: text.removeExits, onRemove: () => save() }}
          onClose={() => setIsOpen(false)}
          onSave={save}
        />
      )}
    </div>
  )
}
