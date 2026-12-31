import { useApi, useUser } from '@vocator/plugin-kit/screen';
import { Section, TextLink, useLanguage, useWords } from '@vocator/ui-kit';

import type { FormAction } from '../../../server/src/form-content.ts';
import { pointsIn, type Often } from '../../../server/src/score-changes.ts';
import { useShownTitle, type Score } from './use-scores.ts';
import { scoreWords } from './words.ts';

interface FormRule {
  id: string;
  scoreId: string;
  title: string;
  points: number;
  often: Often;
}

/** The points that this form gives itself, and those that every form gives by the rules of scores. */
export function FormPoints({ actions = [] }: { actions?: FormAction[] }) {
  return useUser().may('scores.view') && <Points actions={actions} />;
}

/** Nothing shows while no rule and no action gives points. */
function Points({ actions }: { actions: FormAction[] }) {
  const text = useWords(scoreWords);
  const { number } = useLanguage();
  const shown = useShownTitle();
  const hasOwn = actions.some(({ type }) => type === 'score');
  const { data: every } = useApi<{ rules: FormRule[] }>('/scores/form-rules');
  const { data: all } = useApi<{ scores: Score[] }>(hasOwn ? '/scores' : undefined);
  const own = (all?.scores ?? []).flatMap(({ id, title }) =>
    actions
      .flatMap((action) => (action.type === 'score' ? pointsIn(action.changes, id) : []))
      .map((points, at) => ({ id: `${id} ${at}`, scoreId: id, title, points })),
  );
  const rules = every?.rules ?? [];
  if (!own.length && !rules.length) {
    return null;
  }
  const line = (one: Omit<FormRule, 'often'>, note?: string) => (
    <li key={one.id}>
      {number(one.points, { signDisplay: 'always' })}{' '}
      <TextLink to={`/contacts/scores/${one.scoreId}`}>
        <bdi>{shown(one.title)}</bdi>
      </TextLink>
      {note && <span className="text-text-muted"> ({note})</span>}
    </li>
  );
  return (
    <Section
      title={text.formPoints}
      intro={own.length > 0 && rules.length > 0 ? text.bothPoints : undefined}
    >
      {own.length > 0 && (
        <div>
          <h3 className="text-small font-medium text-text-muted">{text.ownPoints}</h3>
          <ul>{own.map((one) => line(one))}</ul>
        </div>
      )}
      {rules.length > 0 && (
        <div>
          <h3 className="text-small font-medium text-text-muted">{text.everyForm}</h3>
          <ul>{rules.map((rule) => line(rule, text.oftens[rule.often].toLowerCase()))}</ul>
        </div>
      )}
    </Section>
  );
}
