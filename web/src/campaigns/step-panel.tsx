import {
  CopyIcon,
  CopySimpleIcon,
  DotsThreeIcon,
  TrashIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
} from '@phosphor-icons/react';
import { Component, type ReactNode, useState } from 'react';

import { useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  cx,
  Dialog,
  Field,
  IconButton,
  Menu,
  Notice,
  SidePanel,
  Switch,
  useLanguage,
  useWords,
  type Icon,
  More,
} from '@vocator/ui-kit';

import {
  hasTime,
  type CampaignStart,
  type CampaignStep,
} from '../../../server/src/campaign-content.ts';
import type { CampaignChoices } from '../../../server/src/campaigns.ts';
import type { RuleGroup } from '../../../server/src/rules.ts';
import { sure } from '../sure.ts';
import { usePhone } from '../use-phone.ts';
import { words } from '../words.ts';
import { CampaignContext, useCampaign } from './context.ts';
import { EventAddress, EventData } from './event-start.tsx';
import { eventWords } from './event-words.ts';
import { ExitRules } from './exit-rules.tsx';
import { startFields, startId, StartWith, useStartLook } from './start-choice.tsx';
import { useStepKinds } from './steps.tsx';
import { WhenFields } from './time-fields.tsx';
import { campaignWords } from './words.ts';

/** Next to the canvas, or in a dialog on a phone. */
function Panel({
  title,
  icon,
  className,
  onClose,
  footer,
  children,
}: {
  title: string;
  icon: Icon;
  className?: string;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const phone = usePhone();
  const inside = (
    <div
      data-fields
      // Gets the focus when there is nothing to change, so the arrow keys scroll.
      tabIndex={-1}
      role="group"
      aria-label={title}
      className={cx(
        'flex flex-col gap-5',
        // The buttons below it stay in view.
        !phone && '-mx-5 -my-1 min-h-0 grow overflow-y-auto px-5 py-1',
        // A dialog gives it the focus when it opens. The line around the dialog itself is enough then.
        phone && 'outline-none',
      )}
    >
      {children}
    </div>
  );
  return phone ? (
    <Dialog open title={title} icon={icon} onClose={onClose} actions={footer}>
      {inside}
    </Dialog>
  ) : (
    <SidePanel {...{ title, icon, className, onClose, footer }}>{inside}</SidePanel>
  );
}

/** For who may only look. The links in it still work. */
function Fields({ mayEdit, children }: { mayEdit: boolean; children: ReactNode }) {
  return (
    <fieldset
      disabled={!mayEdit}
      className="contents [&:disabled_button:not([role],[aria-haspopup])]:hidden"
    >
      {children}
    </fieldset>
  );
}

interface Common {
  className?: string;
  problems: string[];
  mayEdit: boolean;
  onClose: () => void;
}

const Problems = ({ problems }: { problems: string[] }) =>
  problems.map((problem) => (
    <Notice key={problem} tone="bad">
      {problem}
    </Notice>
  ));

/** The settings of the start: who comes in, who leaves early, and what happens with spam. */
export function StartPanel({
  start,
  stay,
  exits,
  choices,
  onChange,
  onStay,
  onExits,
  spam,
  onSpam,
  problems,
  mayEdit,
  ...panel
}: Common & {
  start: CampaignStart;
  /** Whether people stay in the campaign at the end of a path. */
  stay?: true;
  onStay: (stay?: true) => void;
  /** Who leaves early. */
  exits?: RuleGroup;
  onExits: (exits?: RuleGroup) => void;
  choices: CampaignChoices;
  onChange: (start: CampaignStart) => void;
  /** Whether suspected spam has a route of its own. Nothing when there is no form. */
  spam?: boolean;
  onSpam: (on: boolean) => void;
}) {
  // It does not open or close by itself while someone is busy in it.
  const [wasOpen] = useState(Boolean(spam));
  const text = useWords(campaignWords);
  const { may } = useUser();
  const event = useWords(eventWords);
  const isSegment = start.type === 'segment';
  const { language } = useLanguage();
  const { icon, title, name } = useStartLook(start, choices);
  const [address, open, permission] = isSegment
    ? [`/segments/${start.segment}`, text.openSegment, 'segments.view']
    : [`/forms/${startId(start)}`, text.openForm, 'forms.view'];
  const fields = startFields(start, choices, text, language);
  return (
    <Panel {...panel} title={title} icon={icon}>
      <Problems problems={problems} />
      {start.type === 'event' && <EventAddress start={start} event={choices.event} />}
      <Fields mayEdit={mayEdit}>
        <StartWith
          {...{ start, choices, onChange }}
          hint={isSegment ? text.segmentHint : text.formHint}
        />
        {isSegment && (
          <>
            <Switch
              label={text.startPresent}
              hint={text.startPresentHint}
              on={!start.skipPresent}
              onChange={(on) => onChange({ ...start, skipPresent: on ? undefined : true })}
            />
            <Switch
              label={text.endOnLeave}
              hint={text.endOnLeaveHint}
              on={Boolean(start.endOnLeave)}
              onChange={(on) => onChange({ ...start, endOnLeave: on || undefined })}
            />
          </>
        )}
        <Switch
          label={text.startAgain}
          hint={
            isSegment
              ? text.joinAgainHint
              : start.type === 'event'
                ? event.startAgainHint
                : text.startAgainHint
          }
          on={!start.once}
          onChange={(on) => onChange({ ...start, once: on ? undefined : true, single: undefined })}
        />
        {!start.once && (
          <Switch
            label={text.atOnce}
            hint={text.atOnceHint}
            on={!start.single}
            onChange={(on) => onChange({ ...start, single: on ? undefined : true })}
          />
        )}
        <Switch
          label={text.leaveAtEnd}
          hint={text.leaveAtEndHint}
          on={!stay}
          onChange={(on) => onStay(on ? undefined : true)}
        />
        <ExitRules exits={exits} onChange={onExits} />
        {spam !== undefined && (
          <More title={text.advanced} open={wasOpen} flush>
            <Switch label={text.spamRoute} hint={text.spamRouteHint} on={spam} onChange={onSpam} />
          </More>
        )}
      </Fields>
      {start.type === 'event' ? (
        <EventData {...{ start, onChange, mayEdit }} event={choices.event} />
      ) : (
        name !== undefined && (
          <>
            {start.type !== 'plugin' && may(permission) && (
              <Button kind="second" size="small" to={address} className="self-start">
                {open}
              </Button>
            )}
            <section className="rounded-control bg-surface-tint p-4">
              <h3 className="font-semibold">{text.answers}</h3>
              {fields.length ? (
                <>
                  <p className="text-small text-text-muted">
                    {start.type === 'plugin'
                      ? text.givenText
                      : isSegment
                        ? text.segmentText
                        : text.answersText}
                  </p>
                  <ul className="mt-3 flex flex-col gap-2">
                    {fields.map(({ id, title }) => (
                      <li key={id} className="wrap-anywhere">
                        <bdi className="font-medium">{title}</bdi>
                        <span className="block text-small text-text-muted">
                          {text.tag(`\u2068{{${id}}}\u2069`)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="text-small text-text-muted">
                  {start.type === 'plugin' ? text.nothingGiven : text.noAnswers}
                </p>
              )}
            </section>
          </>
        )
      )}
    </Panel>
  );
}

export function StepPanel({
  step,
  title,
  usual,
  icon,
  onChange,
  onMove,
  onDuplicate,
  onCopy,
  onRemove,
  problems,
  mayEdit,
  before,
  about,
  ...panel
}: Common & {
  step: CampaignStep;
  /** The steps with an email that can come before it. */
  before: CampaignStep[];
  /** What came of it, above the settings. */
  about?: ReactNode;
  title: string;
  /** What the step is called without a name of its own. */
  usual: string;
  icon: Icon;
  onChange: (change: Partial<CampaignStep>, typing?: string) => void;
  /** Without one, it is already the first or the last. */
  onMove: { earlier?: () => void; later?: () => void };
  onDuplicate?: () => void;
  onCopy: () => void;
  onRemove: () => void;
}) {
  const text = useWords(campaignWords);
  const own = useWords(words);
  const campaign = useCampaign();
  const { tools } = campaign;
  const kind = useStepKinds().find(step);
  const Settings = kind?.screen?.Settings;
  const pluginName = step.pluginName || sure(step.type.split(':')[0]);
  return (
    <Panel
      {...panel}
      {...{ title, icon }}
      footer={
        mayEdit && (
          <>
            <Button type="button" kind="quiet" icon={TrashIcon} onClick={onRemove}>
              {text.removeStep}
            </Button>
            <span className="ms-auto flex items-center gap-1">
              <Menu
                align="end"
                items={[
                  {
                    ...{ label: text.earlier, icon: ArrowLeftIcon, disabled: !onMove.earlier },
                    onSelect: () => onMove.earlier?.(),
                  },
                  {
                    ...{ label: text.later, icon: ArrowRightIcon, disabled: !onMove.later },
                    onSelect: () => onMove.later?.(),
                  },
                  'divider',
                  {
                    ...{ label: text.duplicate, icon: CopySimpleIcon, disabled: !onDuplicate },
                    onSelect: () => onDuplicate?.(),
                  },
                  { label: text.copyStep, icon: CopyIcon, onSelect: onCopy },
                ]}
                trigger={(open) => (
                  <IconButton {...open} type="button" icon={DotsThreeIcon} label={text.more} />
                )}
              />
              <Button type="button" kind="second" onClick={panel.onClose}>
                {own.done}
              </Button>
            </span>
          </>
        )
      }
    >
      <Problems problems={problems} />
      {about}
      <Fields mayEdit={mayEdit}>
        <Field
          label={text.stepName}
          placeholder={usual}
          autoComplete="off"
          maxLength={200}
          value={step.name ?? ''}
          onChange={({ target }) => onChange({ name: target.value || undefined }, 'name')}
        />
        {!kind || kind.state === 'failed' ? (
          <p className="text-text-muted">{text.pluginGone(`\u2068${pluginName}\u2069`)}</p>
        ) : kind.state === 'loading' ? (
          <p className="text-text-muted">{text.pluginLoading}</p>
        ) : (
          Settings && (
            <Safe key={step.id} name={pluginName}>
              <CampaignContext value={{ ...campaign, before }}>
                <Settings
                  settings={step.settings}
                  tools={tools}
                  onChange={(change) =>
                    // What is `undefined` goes away. Another kind of wait replaces all of it.
                    onChange(
                      {
                        settings: JSON.parse(
                          JSON.stringify(
                            ['wait', 'until'].includes(step.type) && 'for' in change
                              ? change
                              : { ...step.settings, ...change },
                          ),
                        ),
                      },
                      `settings:${Object.keys(change).join()}`,
                    )
                  }
                />
              </CampaignContext>
            </Safe>
          )
        )}
        {hasTime(step.type) && (
          <WhenFields when={step.when} onChange={(when) => onChange({ when }, 'when')} />
        )}
      </Fields>
    </Panel>
  );
}

/** A mistake in the settings of a plugin does not take the whole campaign away. */
class Safe extends Component<{ name: string; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError = () => ({ failed: true });

  override render() {
    return this.state.failed ? <Broken name={this.props.name} /> : this.props.children;
  }
}
function Broken({ name }: { name: string }) {
  const text = useWords(campaignWords);
  return <Notice tone="bad">{text.pluginGone(`\u2068${name}\u2069`)}</Notice>;
}
