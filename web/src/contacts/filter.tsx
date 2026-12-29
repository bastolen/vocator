import { useEffect, useRef, useState } from 'react';

import { useUser } from '@vocator/plugin-kit/screen';
import { Button, Content, Notice, Row, Stack, useWords } from '@vocator/ui-kit';

import { areSame, type RuleGroup } from '../../../server/src/rules.ts';
import { SaveAsSegment } from '../segments/new-segment.tsx';
import { focusOnWrong, isFinished, noRules, RuleEditor } from '../segments/rule-editor.tsx';
import { useAboutRules } from '../segments/use-segments.ts';
import { segmentWords } from '../segments/words.ts';

/** The rules above the list of contacts. Nothing is searched until someone asks for it. */
export function Filter({
  id,
  filter = noRules,
  onChange,
  onClear,
}: {
  id: string;
  /** What the list shows now. */
  filter?: RuleGroup;
  onChange: (rules: RuleGroup) => void;
  onClear: () => void;
}) {
  const text = useWords(segmentWords);
  const { may } = useUser();
  const about = useAboutRules('/contacts/filters');
  const [draft, setDraft] = useState(filter);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  // Someone went back, or cleared it.
  const last = useRef(filter);
  useEffect(() => {
    if (areSame(last.current, filter)) {
      return;
    }
    last.current = filter;
    setDraft(filter);
    setTried(false);
  }, [filter]);

  function whenFinished(next: () => void) {
    if (about.data && isFinished(draft, about.data.subjects)) {
      return next();
    }
    setTried(true);
    requestAnimationFrame(focusOnWrong);
  }
  return (
    <section
      id={id}
      aria-label={text.filter}
      className="rounded-card p-5 shadow-[inset_0_0_0_1px_var(--color-line)] max-sm:p-3"
    >
      <Content {...about} kind="form">
        {(about) => (
          <Stack>
            <RuleEditor
              about={about}
              tried={tried}
              value={draft}
              onChange={(rules) => {
                setDraft(rules);
                setTried(false);
              }}
            />
            {tried && <Notice tone="bad" title={text.notFinishedTitle} />}
            <Row className="gap-2.5">
              <Button type="button" onClick={() => whenFinished(() => onChange(draft))}>
                {text.apply}
              </Button>
              {(filter.rules.length > 0 || draft.rules.length > 0) && (
                <Button
                  type="button"
                  kind="second"
                  onClick={() => {
                    setDraft(noRules);
                    onClear();
                  }}
                >
                  {text.clearFilter}
                </Button>
              )}
              {may('segments.edit') && draft.rules.length > 0 && (
                <Button
                  type="button"
                  kind="quiet"
                  onClick={() => whenFinished(() => setSaving(true))}
                >
                  {text.saveAs}
                </Button>
              )}
            </Row>
          </Stack>
        )}
      </Content>
      {saving && <SaveAsSegment rules={draft} onClose={() => setSaving(false)} />}
    </section>
  );
}
