import { ArrowUUpLeftIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import { Button, Dialog, Stack, TextArea, useWords } from '@vocator/ui-kit';

import { usePluginParts } from '../plugin-parts.tsx';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import type { Content, Draft, Problem } from './draft.ts';
import { Editor } from './editor.tsx';
import { emailWords } from './words.ts';

/** Where someone writes the email itself, in parts or in code. */
export function Write({
  draft,
  content,
  problems,
  open,
  say,
}: {
  draft: Draft;
  content: Content;
  /** What has to change, as of the last save. */
  problems: Problem[];
  /** The ones to show at the parts. */
  open: Problem[];
  say: (problem: Problem) => string;
}) {
  const text = useWords(emailWords);
  const own = useWords(words);
  const hasMoreBelow = usePluginParts('email.section').length > 0;
  const [asking, setAsking] = useState<'code' | 'parts'>();
  // The button that someone pressed is gone then, so the keyboard goes on in what came.
  const inCode = content.mjml !== undefined;
  const before = useRef(inCode);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (before.current === inCode) {
      return;
    }
    before.current = inCode;
    // The dialog gives the focus back first.
    requestAnimationFrame(() =>
      page.current?.querySelector<HTMLElement>(inCode ? '[name=mjml]' : 'button:enabled')?.focus(),
    );
  }, [inCode]);
  const set = (change: Partial<Content>) =>
    draft.change({ content: { ...draft.get().content, ...change } });

  return (
    <>
      <div ref={page}>
        {content.mjml === undefined ? (
          <Editor
            content={content}
            onChange={set}
            problems={open}
            say={say}
            onCode={() => setAsking('code')}
            hasMoreBelow={hasMoreBelow}
          />
        ) : (
          <Stack>
            {/* An empty list is of an email that never had blocks. */}
            {content.blocks.length > 0 && (
              <div className="flex justify-end">
                <Button
                  kind="second"
                  size="small"
                  icon={ArrowUUpLeftIcon}
                  onClick={() => setAsking('parts')}
                >
                  {text.toParts}
                </Button>
              </div>
            )}
            <TextArea
              name="mjml"
              label={text.code}
              hint={text.codeHint}
              // Someone who writes code wants to know right away.
              error={problems.filter(({ at }) => at === 'mjml').map(say)[0]}
              rows={24}
              maxLength={200_000}
              spellCheck={false}
              dir="ltr"
              className="font-mono text-[13.5px]"
              value={content.mjml}
              onChange={({ target }) => set({ mjml: target.value })}
            />
          </Stack>
        )}
      </div>
      {asking === 'code' && (
        <ToCode
          draft={draft}
          onClose={() => setAsking(undefined)}
          onDone={(mjml) => {
            setAsking(undefined);
            // The blocks stay, for when someone goes back.
            set({ mjml });
          }}
        />
      )}
      <Dialog
        open={asking === 'parts'}
        onClose={() => setAsking(undefined)}
        title={text.toPartsTitle}
        intro={text.toPartsText}
        actions={
          <>
            <Button type="button" kind="second" onClick={() => setAsking(undefined)}>
              {own.cancel}
            </Button>
            <Button
              type="button"
              onClick={() => {
                setAsking(undefined);
                set({ mjml: undefined });
              }}
            >
              {text.toParts}
            </Button>
          </>
        }
      />
    </>
  );
}

/** Asks first, because a change in the code does not come back in the blocks. */
function ToCode({
  draft,
  onClose,
  onDone,
}: {
  draft: Draft;
  onClose: () => void;
  onDone: (mjml: string) => void;
}) {
  const text = useWords(emailWords);
  const own = useWords(words);
  const { busy, run, problem } = useTask();
  const change = async () => {
    // Without a connection, the page behind this says so.
    if (!(await draft.flush())) {
      return onClose();
    }
    onDone((await api<{ mjml: string }>(`/emails/${draft.id}/mjml`)).mjml);
  };
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={() => run(change)}
      title={text.toCodeTitle}
      intro={text.toCodeText}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.toCode}</Button>
        </>
      }
    >
      {problem && <p className="text-danger">{problem}</p>}
    </Dialog>
  );
}
