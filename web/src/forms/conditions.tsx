import { GitBranchIcon, WarningIcon } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';

import { Button, cx, Glyph, useLanguage, useWords } from '@vocator/ui-kit';

import { isGoodCondition, subjectsBefore } from '../../../server/src/form-conditions.ts';
import type { FormBlock } from '../../../server/src/form-content.ts';
import type { RuleGroup, Subject } from '../../../server/src/rules.ts';
import { inOrder } from '../editor/tree.ts';
import { emailWords } from '../emails/words.ts';
import { RulesDialog } from '../segments/rules-dialog.tsx';
import { useSayRules } from '../segments/say-rules.ts';
import { sure } from '../sure.ts';
import type { Conditional } from './blocks.ts';
import type { FormTools } from './form-block.tsx';
import { useNameOfKind, usePluginQuestions } from './plugin-questions.tsx';
import { useCountryName } from './use-country-name.ts';
import { useFormFields } from './use-form-fields.ts';
import { formWords } from './words.ts';

/** The questions before a block, which its condition can be about, in the words of whoever looks. */
function useSubjects(blocks: FormBlock[], id: string): Subject[] {
  const { find } = usePluginQuestions();
  const { countries } = useFormFields();
  const { locale, number } = useLanguage();
  const { blockAt } = useWords(emailWords);
  const countryName = useCountryName();
  const nameOfKind = useNameOfKind();
  const options = useMemo(
    () =>
      countries
        .map((value) => ({ value, label: countryName(value) }))
        .toSorted((one, other) => one.label.localeCompare(other.label, locale)),
    [countries, countryName, locale],
  );
  const all = inOrder(blocks);
  return subjectsBefore(blocks, id, (block) => find(block)?.base, options).map((subject) => {
    const index = all.findIndex(({ id }) => id === subject.on);
    // Nobody wrote its title yet.
    const title = subject.title.trim() || blockAt(nameOfKind(sure(all[index])), number(index + 1));
    return { ...subject, title };
  });
}

const none = { tags: [], owners: [], segments: [] };

interface Props {
  block: Conditional;
  tools: FormTools;
}

/** Above a block on the form, so it is clear that not everyone gets it. */
export function ConditionLine({ block: { id, showIf }, tools }: Props) {
  const text = useWords(formWords);
  const subjects = useSubjects(tools.blocks, id);
  const say = useSayRules(subjects, text.goneQuestion);
  if (!showIf) {
    return null;
  }
  return (
    <p
      dir={document.documentElement.dir}
      className="v-tools flex items-start gap-1.5 px-2.5 pt-2 text-small text-(--vf-muted)"
    >
      <Glyph icon={GitBranchIcon} size={14} className="mt-[3px] shrink-0" />
      <span className="line-clamp-2 min-w-0 wrap-anywhere">{text.shownIf(say(showIf))}</span>
    </p>
  );
}

/** In the settings of a block: when it is there. */
export function ConditionSettings({ block, tools }: Props) {
  const text = useWords(formWords);
  const [open, setOpen] = useState(false);
  const subjects = useSubjects(tools.blocks, block.id);
  const say = useSayRules(subjects, text.goneQuestion);
  const { showIf } = block;
  const save = (rules?: RuleGroup) => {
    setOpen(false);
    tools.change({ ...block, showIf: rules?.rules.length ? rules : undefined }, '');
  };
  const isGood = !showIf || isGoodCondition(showIf, subjects);
  return (
    <div
      role="group"
      aria-label={text.condition}
      className={cx(
        'flex flex-col items-start gap-2',
        'border-t border-line pt-4 first:border-0 first:pt-0',
      )}
    >
      <span aria-hidden className="text-[13.5px] leading-[18px] font-semibold">
        {text.condition}
      </span>
      <p className="text-small wrap-anywhere text-text-muted">
        {showIf
          ? text.shownIf(say(showIf))
          : subjects.length
            ? block.type === 'step'
              ? text.stepAlways
              : text.always
            : text.noQuestionBefore}
      </p>
      {!isGood && (
        <p className="flex items-start gap-1.5 text-small font-medium text-danger">
          <Glyph icon={WarningIcon} size={14} className="mt-[3px] shrink-0" />
          {text.badCondition}
        </p>
      )}
      {(showIf || subjects.length > 0) && (
        <Button
          type="button"
          kind="second"
          size="small"
          icon={GitBranchIcon}
          className="max-sm:h-11"
          onClick={() => setOpen(true)}
        >
          {showIf ? text.changeCondition : text.addCondition}
        </Button>
      )}
      {open && (
        <RulesDialog
          flat
          title={text.condition}
          intro={text.conditionText}
          value={showIf}
          about={{ subjects, ...none }}
          goneText={text.goneQuestionText}
          remove={showIf && { label: text.removeCondition, onRemove: () => save() }}
          onClose={() => setOpen(false)}
          onSave={save}
        />
      )}
    </div>
  );
}
