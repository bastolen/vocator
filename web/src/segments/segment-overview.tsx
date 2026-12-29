import { FunnelSimpleIcon } from '@phosphor-icons/react';

import { useApi } from '@vocator/plugin-kit/screen';
import { Button, Content, Empty, Line, useLanguage, useWords } from '@vocator/ui-kit';

import type { Segment } from './use-segments.ts';
import { segmentWords } from './words.ts';

/** How many people were in it over time, and how many joined and left. */
export function SegmentOverview({
  segment,
  mayEdit,
  onRules,
}: {
  segment: Segment;
  mayEdit: boolean;
  /** Goes to the rules. */
  onRules: () => void;
}) {
  const text = useWords(segmentWords);
  const isNew = !segment.updatedAt && segment.people === 0;
  const hasRules = !segment.rules || segment.rules.rules.length > 0;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lead font-semibold">{text.overTime}</h2>
      {isNew ? (
        <Empty
          icon={FunnelSimpleIcon}
          title={hasRules ? text.noLineYet : text.noRulesYet}
          action={mayEdit && !hasRules && <Button onClick={onRules}>{text.toRules}</Button>}
        >
          {hasRules ? text.noLineYetText : text.noRules}
        </Empty>
      ) : (
        <OverTime key={`${segment.people} ${segment.updatedAt}`} segment={segment} />
      )}
    </section>
  );
}

interface History {
  unit: 'hour' | 'day' | 'week' | 'month';
  points: { at: string; people: number; joined: number; left: number }[];
}

function OverTime({ segment }: { segment: Segment }) {
  const text = useWords(segmentWords);
  const { number, date } = useLanguage();
  const history = useApi<History>(`/segments/${segment.id}/history`);
  function period(unit: History['unit'], at: string) {
    if (unit === 'month') {
      return date(at, { month: 'long', year: 'numeric' });
    }
    const day = { day: 'numeric', month: 'short' } as const;
    if (unit === 'hour') {
      return date(at, { ...day, hour: '2-digit', minute: '2-digit' });
    }
    const shown = date(at, { ...day, year: 'numeric' });
    return unit === 'week' ? text.weekOf(shown) : shown;
  }
  return (
    <Content {...history} kind="text">
      {({ unit, points }) => (
        <Line
          label={text.lineLabel(number(segment.people))}
          periods={points.map(({ at }) => period(unit, at))}
          lines={[
            { title: text.people, values: points.map(({ people }) => people) },
            { title: text.joined, values: points.map(({ joined }) => joined) },
            { title: text.left, values: points.map(({ left }) => left) },
          ]}
        />
      )}
    </Content>
  );
}
