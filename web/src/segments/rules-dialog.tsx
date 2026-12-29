import { TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { createPortal } from 'react-dom';

import { Button, Dialog, Notice, useWords } from '@vocator/ui-kit';

import type { RuleGroup } from '../../../server/src/rules.ts';
import { words } from '../words.ts';
import { focusOnWrong, isFinished, RuleEditor } from './rule-editor.tsx';
import type { AboutRules } from './use-segments.ts';
import { segmentWords } from './words.ts';

interface Props {
  title: string;
  intro: string;
  /** The rules that are there now. */
  value?: RuleGroup;
  about: AboutRules;
  /** Without headings between what a rule can be about. */
  flat?: boolean;
  /** What to do with a rule about something that is gone. */
  goneText: string;
  /** Shows a button that takes all rules away. */
  remove?: { label: string; onRemove: () => void };
  onClose: () => void;
  onSave: (rules: RuleGroup) => void;
}

/** Rules in a dialog. Nothing changes behind it until they are finished. */
export function RulesDialog(props: Props) {
  return createPortal(
    // Its keys are not for what is behind it.
    <div role="presentation" onKeyDown={(event) => event.stopPropagation()} className="contents">
      <Rules {...props} />
    </div>,
    document.body,
  );
}

function Rules({ title, intro, value, about, flat, goneText, remove, onClose, onSave }: Props) {
  const own = useWords(words);
  const { notFinishedTitle } = useWords(segmentWords);
  const [rules, setRules] = useState<RuleGroup>(
    value?.rules.length ? value : { match: 'all', rules: [{ on: '', is: 'is' }] },
  );
  const [tried, setTried] = useState(false);
  function save() {
    if (isFinished(rules, about.subjects)) {
      return onSave(rules);
    }
    setTried(true);
    requestAnimationFrame(focusOnWrong);
  }
  return (
    <Dialog
      open
      width="wide"
      onClose={onClose}
      onSubmit={save}
      {...{ title, intro }}
      actions={
        <>
          {remove && (
            <Button
              type="button"
              kind="quiet"
              icon={TrashIcon}
              className="me-auto max-sm:me-0"
              onClick={remove.onRemove}
            >
              {remove.label}
            </Button>
          )}
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button>{own.save}</Button>
        </>
      }
    >
      <RuleEditor
        {...{ about, flat, goneText, tried }}
        value={rules}
        onChange={(rules) => {
          setRules(rules);
          setTried(false);
        }}
      />
      {tried && <Notice tone="bad" title={notFinishedTitle} />}
    </Dialog>
  );
}
