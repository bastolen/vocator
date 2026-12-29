import {
  CursorClickIcon,
  EnvelopeSimpleIcon,
  GlobeSimpleIcon,
  NotePencilIcon,
  PlusIcon,
  TagIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';

import {
  Button,
  NumberField,
  Row,
  Rule,
  RuleGroup,
  RuleJoin,
  SelectField,
  type Join,
} from '@vocator/ui-kit';

import preview from '../.storybook/preview.tsx';

const nothing = () => {};
const choices = (...labels: string[]) => labels.map((label) => ({ value: label, label }));

/**
 * Rules for a segment, a filter or a split, written as a sentence.
 *
 * - A rule reads aloud as a sentence: "opened any email in the last 30 days". Give its fields `hideLabel`.
 * - With `more`, a rule has a second line, for how many and when.
 * - `RuleGroup` holds rules that belong together. Put a group in a group for "this, or that and that". Segments go up to five deep.
 * - `RuleJoin` stands between two rules or groups and says how they go together. Inside one group it is "or" everywhere, or a mix of "and" and "and not".
 */
const meta = preview.meta({
  title: 'Forms/Rule',
  component: Rule,
});

export const Examples = meta.story(function Example() {
  const [outside, setOutside] = useState<Join>('and');
  const [inside, setInside] = useState<Join>('or');
  return (
    <div>
      <RuleGroup label="Where they live">
        <Rule icon={GlobeSimpleIcon} label="the rule about the country" onRemove={nothing}>
          lives in
          <SelectField hideLabel label="Country" options={choices('the Netherlands', 'Belgium')} />
        </Rule>
      </RuleGroup>
      <RuleJoin value={outside} onChange={setOutside} />
      <RuleGroup label="What they did">
        <Rule
          icon={EnvelopeSimpleIcon}
          label="the rule about emails"
          onRemove={nothing}
          more={
            <>
              <SelectField hideLabel label="How many" options={choices('at least', 'never')} />
              <NumberField hideLabel label="Number of emails" defaultValue={1} unit="email" />
              in the last
              <NumberField hideLabel label="Number of days" defaultValue={30} unit="days" />
            </>
          }
        >
          <SelectField hideLabel label="What" options={choices('opened', 'clicked in')} />
          <SelectField
            hideLabel
            label="Which email"
            options={choices('any email', 'Spring programme')}
          />
        </Rule>
        <RuleJoin value={inside} onChange={setInside} options={['and', 'or']} />
        <RuleGroup label="Asked for something">
          <Rule icon={NotePencilIcon} label="the rule about the form" onRemove={nothing}>
            sent the form
            <SelectField hideLabel label="Form" options={choices('Request a brochure')} />
          </Rule>
          <RuleJoin value="and" onChange={nothing} options={['and', 'or']} />
          <Rule icon={CursorClickIcon} label="the rule about the page" onRemove={nothing}>
            visited
            <SelectField hideLabel label="Page" options={choices('Course prices')} />
          </Rule>
        </RuleGroup>
      </RuleGroup>
      <RuleJoin value="and not" onChange={nothing} />
      <RuleGroup label="Who to leave out">
        <Rule icon={TagIcon} label="the rule about the tag" onRemove={nothing}>
          has the tag
          <SelectField hideLabel label="Tag" options={choices('Student', 'Teacher')} />
        </Rule>
      </RuleGroup>
      <div style={{ marginTop: 16 }}>
        <Row>
          <Button kind="second" icon={PlusIcon}>
            Add a rule
          </Button>
          <Button kind="second" icon={PlusIcon}>
            Add a group
          </Button>
        </Row>
      </div>
    </div>
  );
});
