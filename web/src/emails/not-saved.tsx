import { useEffect } from 'react';
import { useNavigate } from 'react-router';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import type { Unchecked } from '@vocator/plugin-kit/screen';
import { Button, Notice, toast, useLanguage, useWords } from '@vocator/ui-kit';

import { useNewest } from '../use-newest.ts';
import { useExplain, useTask } from '../use-task.ts';
import { inOrder, isColumns, isBox } from './blocks.ts';
import type { Block, Draft, Problem } from './draft.ts';
import { useEditorWords, useInPage } from './in-page.ts';
import { useNameOfKind } from './plugin-blocks.tsx';
import { emailWords } from './words.ts';

/** Says what could not be saved when someone goes to another page. It is kept until they come back. */
export function useLeave(draft: Draft<Unchecked, Unchecked>) {
  const text = useWords(emailWords);
  const navigate = useNavigate();
  const left = useNewest(
    () =>
      void draft.flush().then((saved) => {
        if (saved) {
          return;
        }
        toast({
          kind: 'failed',
          title: text.leftUnsaved(draft.get().name),
          action: { label: text.goBack, onClick: () => navigate(draft.path) },
        });
      }),
  );
  useEffect(() => () => left.current(), [left]);
}

/** Says what is wrong with one of these blocks. */
export function useSay(blocks: Block[]) {
  const text = useEditorWords(emailWords);
  const inPage = useInPage();
  const { number, language } = useLanguage();
  const nameOfKind = useNameOfKind();
  return (problem: Problem) => {
    const all = inOrder(blocks);
    const index = all.findIndex(({ id }) => problem.at === id || problem.at === `${id}-link`);
    const block = all[index];
    const name = block && text.blockAt(nameOfKind(block), number(index + 1));
    const holds = block && (isColumns(block) || isBox(block));
    if (name && holds && problem.problem === 'empty') {
      return text.nothingInside(name);
    }
    if (inPage && name && problem.problem === 'tag') {
      return `${name}: ${text.unknownTag(problem.detail ?? '{{ }}')}`;
    }
    const detail = problem.details?.[language] ?? problem.detail;
    return text.problem({ ...problem, detail }, name);
  };
}

interface Props {
  draft: Draft<Unchecked, Unchecked>;
  reload: () => void;
  /** For what is not the draft of an email. */
  own?: { notSaved: string; otherChange: string };
}

/** Says why the last changes are not saved, and what to do about it. */
export function NotSaved({ draft, reload, own }: Props) {
  const text = { ...useWords(emailWords), ...own };
  const explain = useExplain();
  const { status, error } = draft.get();
  if (status === 'offline') {
    return (
      <Notice tone="wait" title={text.notSaved}>
        {text.noConnection}
      </Notice>
    );
  }
  if (status === 'refused') {
    return (
      <Notice tone="bad" title={text.notSaved}>
        {explain(error)}
      </Notice>
    );
  }
  return status === 'conflict' && <Conflict {...{ draft, reload, own }} />;
}

/** Someone else saved while this person was writing, so they choose what stays. */
function Conflict({ draft, reload, own }: Props) {
  const text = { ...useWords(emailWords), ...own };
  const me = useUser();
  const { busy, run, problem } = useTask();
  const other = useApi<{ changedById: string | null; changedBy: string | null }>(draft.path).data;
  return (
    <Notice tone="bad" stacked title={text.otherChange}>
      <p>
        {other?.changedById === me.id
          ? text.changedByYou
          : text.changedByOther(`\u2068${other?.changedBy ?? text.someone}\u2069`)}
      </p>
      {problem && <p>{problem}</p>}
      <span
        data-surface="white"
        className="mt-3 flex w-fit flex-wrap gap-2 rounded-control bg-transparent!"
      >
        <Button kind="second" size="small" busy={busy} onClick={() => run(draft.keepMine)}>
          {text.keepMine}
        </Button>
        <Button
          kind="second"
          size="small"
          onClick={() =>
            run(async () => {
              draft.reset(await draft.load());
              reload();
            })
          }
        >
          {text.takeTheirs}
        </Button>
      </span>
    </Notice>
  );
}
