import { useLanguage, useWords } from '@vocator/ui-kit';

import type { FormBlock } from '../../../server/src/form-content.ts';
import type { FormProblem } from '../../../server/src/form-problems.ts';
import { inOrder } from '../editor/tree.ts';
import { emailWords } from '../emails/words.ts';
import { useNameOfKind } from './plugin-questions.tsx';
import { formWords } from './words.ts';

/** Says what someone still has to change, with the name of the question. */
export function useSayForm(blocks: FormBlock[]) {
  const text = useWords(formWords);
  const { blockAt } = useWords(emailWords);
  const { number, language } = useLanguage();
  const nameOfKind = useNameOfKind();
  return (problem: FormProblem) => {
    const key = problem.at.replace(/^texts-/, '');
    if (key !== problem.at) {
      return text.textMissing(text.texts[key as keyof typeof text.texts]);
    }
    if (problem.problem === 'file-gone' && problem.at.startsWith('after-')) {
      return text.problem(problem);
    }
    if (problem.at === 'after-text') {
      return text.textMissing(text.afterText);
    }
    if (problem.at === 'after-link') {
      return text.afterMissing;
    }
    if (problem.at === 'sending-picture') {
      return text.sendingGone;
    }
    const all = inOrder(blocks);
    const index = all.findIndex(({ id }) => problem.at === id);
    const block = all[index];
    const detail = problem.details?.[language] ?? problem.detail;
    return text.problem(
      { ...problem, detail },
      block && blockAt(nameOfKind(block), number(index + 1)),
    );
  };
}
