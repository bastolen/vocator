import { PlusIcon, TrashIcon } from '@phosphor-icons/react';
import { useRef } from 'react';

import {
  Button,
  Card,
  ChoiceField,
  IconButton,
  Notice,
  NumberField,
  SelectField,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import {
  isFinished,
  mostAtOnce,
  mostChanges,
  type ScoreChange,
} from '../../../server/src/score-changes.ts';
import { isolate, useShownTitle } from './use-scores.ts';
import { scoreWords } from './words.ts';

export const newChange = (score?: string): ScoreChange => ({
  ...(score && { score }),
  ...{ way: 'add', points: 0 },
});

/** Which scores change and by how much, for a form and for a step of a campaign. */
export function ScoreChangeFields({
  changes,
  scores,
  isWrong = false,
  onChange,
}: {
  changes: ScoreChange[];
  scores: { id: string; name: string }[];
  /** Says what is missing. */
  isWrong?: boolean;
  onChange: (changes: ScoreChange[]) => void;
}) {
  const text = useWords(scoreWords);
  const { number } = useLanguage();
  const shown = useShownTitle();
  const add = useRef<HTMLButtonElement>(null);
  const ScoreField = scores.length > 7 ? ChoiceField : SelectField;
  if (!scores.length && !changes.some(({ score }) => score)) {
    return <Notice title={text.noScores}>{text.noScoresText}</Notice>;
  }
  const changeAt = (at: number, some: Partial<ScoreChange>) =>
    onChange(changes.map((change, place) => (place === at ? { ...change, ...some } : change)));
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-3">
        {changes.map(({ score, way, points }, at) => {
          const label = text.changeNumber(number(at + 1));
          const chosen = scores.find(({ id }) => id === score);
          return (
            // eslint-disable-next-line react/no-array-index-key -- They have no ID, and their fields keep nothing themselves.
            <li key={at}>
              <Card role="group" aria-label={label} className="flex items-start gap-3 p-4!">
                <div className="flex min-w-0 grow flex-col gap-3">
                  <ScoreField
                    label={text.score}
                    placeholder={text.chooseScore}
                    value={score ?? ''}
                    error={isWrong && !score ? text.scoreMissing : undefined}
                    options={[
                      ...scores.map(({ id, name }) => ({ value: id, label: shown(name) })),
                      ...(score && !chosen ? [{ value: score, label: text.goneScore }] : []),
                    ]}
                    onChange={(score) => changeAt(at, { score })}
                  />
                  <div className="flex flex-wrap items-start gap-3">
                    <div className="min-w-32 grow">
                      <SelectField
                        label={text.way}
                        value={way}
                        options={(['add', 'take'] as const).map((value) => ({
                          ...{ value, label: text.ways[value] },
                        }))}
                        onChange={(way) => changeAt(at, { way: way as ScoreChange['way'] })}
                      />
                    </div>
                    <NumberField
                      label={text.howMany}
                      min={1}
                      max={mostAtOnce}
                      step={1}
                      inputMode="numeric"
                      value={points || ''}
                      error={isWrong && !points ? text.pointsMissing : undefined}
                      onChange={({ target }) =>
                        changeAt(at, {
                          points: Math.min(Math.abs(Math.trunc(+target.value)) || 0, mostAtOnce),
                        })
                      }
                    />
                  </div>
                </div>
                {changes.length > 1 && (
                  <IconButton
                    type="button"
                    icon={TrashIcon}
                    label={text.removeChange(chosen ? isolate(shown(chosen.name)) : label)}
                    onClick={() => {
                      onChange(changes.filter((_, place) => place !== at));
                      add.current?.focus();
                    }}
                  />
                )}
              </Card>
            </li>
          );
        })}
      </ul>
      {changes.length < mostChanges && (
        <Button
          ref={add}
          type="button"
          kind="second"
          icon={PlusIcon}
          className="self-start"
          // Someone who sees what is missing fills that in first.
          disabled={isWrong && !isFinished(changes)}
          onClick={() => {
            const other = scores.find(({ id }) => !changes.some(({ score }) => score === id));
            onChange([...changes, newChange(other?.id)]);
          }}
        >
          {text.otherScore}
        </Button>
      )}
    </div>
  );
}
