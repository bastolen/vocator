import { useState } from 'react';

import { Button, ChoiceField, Dialog, useWords } from '@vocator/ui-kit';

import { words } from '../words.ts';
import { campaignWords } from './words.ts';

/** Chooses the step where a path goes on. */
export function JoinDialog({
  value = '',
  options,
  onClose,
  onSave,
}: {
  value?: string;
  options: { value: string; label: string; detail?: string }[];
  onClose: () => void;
  /** Without a step, the path ends there. */
  onSave: (to?: string) => void;
}) {
  const text = useWords(campaignWords);
  const own = useWords(words);
  const [to, setTo] = useState(value);
  const [tried, setTried] = useState(false);
  return (
    // Its keys are not for the canvas behind it.
    <div role="presentation" onKeyDown={(event) => event.stopPropagation()} className="contents">
      <Dialog
        open
        title={text.goOn}
        intro={text.goOnText}
        onClose={onClose}
        onSubmit={() => (to ? onSave(to) : setTried(true))}
        actions={
          <>
            {value && (
              <Button
                type="button"
                kind="quiet"
                className="me-auto max-sm:me-0"
                onClick={() => onSave()}
              >
                {text.endHere}
              </Button>
            )}
            <Button type="button" kind="second" onClick={onClose}>
              {own.cancel}
            </Button>
            <Button>{own.save}</Button>
          </>
        }
      >
        <ChoiceField
          label={text.goOnAt}
          placeholder={text.chooseStep}
          error={tried && !to ? text.chooseStep : undefined}
          {...{ value: to, options, onChange: setTo }}
        />
      </Dialog>
    </div>
  );
}
