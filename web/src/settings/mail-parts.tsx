import { useState, type ReactNode } from 'react';

import { ApiError } from '@vocator/plugin-kit/screen';
import { Button, cx, Field, Notice, useWords } from '@vocator/ui-kit';

import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { isolate } from './mail-data.ts';

/** How the fields look that have something technical in them, such as an address. */
export const technical = {
  dir: 'ltr',
  height: 44,
  autoComplete: 'off',
  autoCapitalize: 'off',
  spellCheck: false,
} as const;

export function Code({ children }: { children: string | number }) {
  return <bdi dir="ltr">{children}</bdi>;
}

/** The name and the address of a sender. */
export function SenderFields({
  name,
  address,
  problem,
  onChange,
}: {
  name: string;
  address: string;
  problem?: string;
  onChange: (change: { name?: string; address?: string }) => void;
}) {
  const text = useWords(words);
  return (
    <>
      <Field
        label={text.senderName}
        height={44}
        autoComplete="off"
        maxLength={100}
        value={name}
        onChange={(event) => onChange({ name: event.target.value })}
      />
      <Field
        {...technical}
        label={text.senderAddress}
        maxLength={320}
        required
        value={address}
        error={problem}
        onChange={(event) => onChange({ address: event.target.value.trim() })}
      />
    </>
  );
}

/** Saves something that Vocator first tries with a test email, and says how that went. */
export function useTested(reload: () => void) {
  const [sentTo, setSentTo] = useState<string>();
  const [nothingNew, setNothingNew] = useState(false);
  const task = useTask();
  const reset = () => {
    setSentTo(undefined);
    setNothingNew(false);
  };
  return {
    ...task,
    sentTo,
    nothingNew,
    clear() {
      reset();
      task.clear();
    },
    save: (isChanged: boolean, work: () => Promise<{ to?: string }>) =>
      task.run(async () => {
        reset();
        if (!isChanged) {
          return setNothingNew(true);
        }
        try {
          setSentTo((await work()).to);
        } catch (error) {
          const code = error instanceof ApiError ? error.code : undefined;
          if (code === 'changed-meanwhile' || code === 'set-in-env') {
            reload();
          }
          throw error;
        }
        reload();
      }),
  };
}

/** What is under such a form: how it went, the button, and where the test email goes. */
export function TestedEnd({
  task: { busy, error, problem, sentTo, nothingNew },
  shownAtField,
  to,
  hint,
  inSetup,
  children,
}: {
  task: ReturnType<typeof useTested>;
  /** The mistake is at a field already. */
  shownAtField: boolean;
  to: string;
  /** In the place of where the test email goes. */
  hint?: string;
  inSetup?: boolean;
  children?: ReactNode;
}) {
  const text = useWords(words);
  const notSent = error?.code?.startsWith('mail-') || error?.code === 'too-many-tests';
  return (
    <div className="flex w-full flex-col gap-4 border-t border-line pt-7">
      {problem && !shownAtField && (
        <Notice tone="bad" title={notSent ? text.notSaved : problem}>
          {notSent && problem}
        </Notice>
      )}
      <div role="status" className="empty:hidden">
        {sentTo && (
          <Notice tone="good" title={`${text.saved}.`}>
            {text.testSent(isolate(sentTo))}
          </Notice>
        )}
        {nothingNew && <Notice title={text.nothingNew}>{text.noTest}</Notice>}
      </div>
      <div className={cx('flex flex-wrap', inSetup ? 'gap-3 max-sm:flex-col' : 'gap-2')}>
        <Button busy={busy} size={inSetup ? 'large' : undefined}>
          {inSetup ? text.saveAndContinue : text.save}
        </Button>
        {children}
      </div>
      {!sentTo && <p className="text-text-muted">{hint ?? text.testFirst(isolate(to))}</p>}
    </div>
  );
}
