import {
  ArrowBendUpLeftIcon,
  ChartLineUpIcon,
  DotsThreeIcon,
  EnvelopeSimpleIcon,
  FunnelSimpleIcon,
  PlusIcon,
  PuzzlePieceIcon,
  TagIcon,
} from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  ChoiceField,
  Dialog,
  Field,
  IconButton,
  IconTile,
  Menu,
  Notice,
  SelectField,
  Stack,
  Switch,
  TagField,
  useLanguage,
  useWords,
  type Icon,
} from '@vocator/ui-kit';

import { aboutOf, mostActions, type FormAction } from '../../../server/src/form-content.ts';
import { isFinished } from '../../../server/src/score-changes.ts';
import { newId } from '../emails/draft.ts';
import { useFormActionKinds } from '../plugin-parts.tsx';
import { newChange, ScoreChangeFields } from '../scores/change-fields.tsx';
import { sayChanges, type Score } from '../scores/use-scores.ts';
import { sure } from '../sure.ts';
import { words } from '../words.ts';
import { actionWords } from './action-words.ts';
import { MoreDialog } from './more-dialog.tsx';

interface Named {
  id: string;
  name: string;
}
export interface ActionChoices {
  segments: Named[];
  tags: string[];
  colleagues: Named[];
  /** Only the published ones, and none for who may not send. */
  emails: Named[];
  /** None for who may not see scores. */
  scores: Named[];
}

const icons = {
  ...{ tags: TagIcon, segment: FunnelSimpleIcon, score: ChartLineUpIcon },
  ...{ colleague: EnvelopeSimpleIcon, person: ArrowBendUpLeftIcon, plugin: PuzzlePieceIcon },
};
const isolate = (name: string) => `\u2068${name}\u2069`;

/**
 * Says what an action does. `about` is the name of its segment, colleague or email, when that is known.
 * Give it all actions, because it asks for the names of scores when one of them changes a score.
 */
export function useDescribeAction(
  actions: FormAction[],
): (action: FormAction, about?: string | null) => { icon: Icon; title: string; detail?: string } {
  const said = useLanguage();
  const maySee = useUser().may('scores.view');
  const hasScore = maySee && actions.some(({ type }) => type === 'score');
  const { data: known } = useApi<{ scores: Score[] }>(hasScore ? '/scores' : undefined);
  const scores = (known?.scores ?? []).map(({ id, title }) => ({ id, name: title }));
  const text = useWords(actionWords);
  const { fromPlugin } = useWords(words);
  const kinds = useFormActionKinds();
  return (action: FormAction, about?: string | null) => {
    const icon = icons[action.type];
    if (action.type === 'tags') {
      const [add, remove] = [action.add, action.remove].map((tags) => isolate(tags.join(', ')));
      if (action.add.length && action.remove.length) {
        return { icon, title: text.addTags(sure(add)), detail: text.removeTags(sure(remove)) };
      }
      if (action.add.length) {
        return { icon, title: text.addTags(sure(add)) };
      }
      return {
        icon,
        title: action.remove.length ? text.removeTags(sure(remove)) : text.changeTags,
      };
    }
    if (action.type === 'segment') {
      const name = about ? isolate(about) : text.aSegment;
      return { icon, title: action.way === 'in' ? text.into(name) : text.outOf(name) };
    }
    if (action.type === 'colleague') {
      return {
        ...{ icon, title: text.email(about ? isolate(about) : text.aColleague) },
        detail: action.answers ? text.withAnswers : text.withLink,
      };
    }
    if (action.type === 'person') {
      return { icon, title: text.reply(about ? isolate(about) : text.anEmail) };
    }
    if (action.type === 'score') {
      return { icon, title: text.kinds.score, detail: sayChanges(action.changes, scores, said) };
    }
    // The plugin can be gone, so the action also knows its name itself.
    const kind = kinds.find(({ plugin, key }) => plugin === action.plugin && key === action.action);
    return {
      ...{ icon, title: kind?.title ?? action.name },
      detail: fromPlugin('', kind?.pluginName ?? action.pluginName).trim(),
    };
  };
}

/** The same for someone who may only look, and who gets no names of what they are about. */
export function ReadActions({ actions }: { actions: FormAction[] }) {
  const text = useWords(actionWords);
  const describe = useDescribeAction(actions);
  if (!actions.length) {
    return <p className="text-text-muted">{text.none}</p>;
  }
  return (
    <ul aria-label={text.title} className="flex flex-col gap-3">
      {actions.map((action) => {
        const { icon, title, detail } = describe(action);
        return (
          <li key={action.id} className="flex items-start gap-3">
            <IconTile icon={icon} size={32} tone="quiet" />
            <span className="min-w-0 grow pt-1 wrap-anywhere">
              {title}
              {detail && <span className="block text-small text-text-muted">{detail}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

interface Props {
  actions: FormAction[];
  errorOf: (id: string) => string | undefined;
  onChange: (actions: FormAction[]) => void;
}

/** Next to the form there is little room, so the actions are in a dialog there. */
export function ActionsButton({ actions, errorOf, onChange }: Props) {
  const text = useWords(actionWords);
  const { number } = useLanguage();
  return (
    <MoreDialog
      large
      label={text.actions}
      name="actions"
      about={actions.length ? text.count(actions.length, number(actions.length)) : text.none}
      error={actions.map(({ id }) => errorOf(id)).find(Boolean)}
      button={text.editAll}
      title={text.title}
      intro={text.intro}
    >
      <FormActions {...{ actions, errorOf, onChange }} />
    </MoreDialog>
  );
}

/** What Vocator does after someone sent the form, in this order. */
export function FormActions({ actions, errorOf, onChange }: Props) {
  const text = useWords(actionWords);
  const { fromPlugin } = useWords(words);
  const { language } = useLanguage();
  const describe = useDescribeAction(actions);
  const kinds = useFormActionKinds();
  const { data: choices } = useApi<ActionChoices>('/forms/action-choices');
  const [open, setOpen] = useState<FormAction>();
  const { may } = useUser();
  const nameOf = (action: FormAction) =>
    [choices?.segments, choices?.colleagues, choices?.emails]
      .flatMap((names = []) => names)
      .find(({ id }) => id === aboutOf(action))?.name;

  const save = (action: FormAction) => {
    const isKnown = actions.some(({ id }) => id === action.id);
    onChange(
      isKnown
        ? actions.map((other) => (other.id === action.id ? action : other))
        : [...actions, action],
    );
    setOpen(undefined);
  };

  return (
    <>
      {actions.length ? (
        <ul aria-label={text.title} className="flex flex-col gap-3">
          {actions.map((action) => {
            const { icon, title, detail } = describe(action, nameOf(action));
            const error = errorOf(action.id);
            return (
              <li key={action.id} className="flex items-start gap-3">
                <IconTile icon={icon} size={32} tone={error ? 'bad' : 'quiet'} />
                <span className="min-w-0 grow pt-1 wrap-anywhere">
                  {title}
                  {detail && <span className="block text-small text-text-muted">{detail}</span>}
                  {error && <span className="block text-small text-danger">{error}</span>}
                </span>
                <Menu
                  align="end"
                  items={[
                    { label: text.edit, onSelect: () => setOpen(action) },
                    'divider',
                    {
                      ...{ label: text.remove, danger: true },
                      onSelect: () => onChange(actions.filter(({ id }) => id !== action.id)),
                    },
                  ]}
                  trigger={(open) => (
                    <IconButton
                      {...open}
                      data-name={`action-${action.id}`}
                      icon={DotsThreeIcon}
                      label={text.more(title)}
                    />
                  )}
                />
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-small text-text-muted">{text.none}</p>
      )}
      {actions.length < mostActions && (
        <Menu
          items={[
            ...simple
              .filter((type) => !needs[type] || may(needs[type]))
              .map((type) => ({
                ...{ label: text.kinds[type], icon: icons[type] },
                onSelect: () => setOpen(newAction(type, language === 'nl' ? 'nl' : 'en')),
              })),
            ...kinds
              .filter(({ mayAdd }) => mayAdd)
              .map(({ plugin, key, title, pluginName }) => ({
                ...{ label: fromPlugin(title, pluginName), icon: PuzzlePieceIcon },
                onSelect: () =>
                  setOpen({
                    ...{ id: newId(), type: 'plugin', plugin, action: key },
                    ...{ name: title, pluginName, settings: {} },
                  }),
              })),
          ]}
          trigger={(open) => (
            <Button {...open} type="button" kind="second" icon={PlusIcon} className="self-start">
              {text.add}
            </Button>
          )}
        />
      )}
      {open &&
        createPortal(
          // Its keys are not for the form behind it.
          <div
            role="presentation"
            onKeyDown={(event) => event.stopPropagation()}
            className="contents"
          >
            <EditAction
              action={open}
              choices={choices}
              onSave={save}
              onClose={() => setOpen(undefined)}
            />
          </div>,
          document.body,
        )}
    </>
  );
}

/** The kinds of Vocator itself, in the order of the menu. */
const simple = ['tags', 'segment', 'score', 'colleague', 'person'] as const;
const needs: Partial<Record<(typeof simple)[number], string>> = {
  ...{ score: 'scores.view', person: 'emails.send' },
};

function newAction(type: (typeof simple)[number], language: 'en' | 'nl'): FormAction {
  const id = newId();
  if (type === 'tags') {
    return { id, type, add: [], remove: [] };
  }
  if (type === 'segment') {
    return { id, type, way: 'in' };
  }
  if (type === 'score') {
    return { id, type, changes: [newChange()] };
  }
  if (type === 'person') {
    return { id, type };
  }
  return { id, type, language };
}

/** The dialog for one action of a form, with the fields for its kind. */
function EditAction({
  action: first,
  choices = { segments: [], tags: [], colleagues: [], emails: [], scores: [] },
  onSave,
  onClose,
}: {
  action: FormAction;
  choices?: ActionChoices;
  onSave: (action: FormAction) => void;
  onClose: () => void;
}) {
  const text = useWords(actionWords);
  const own = useWords(words);
  const kinds = useFormActionKinds();
  const [action, setAction] = useState(first);
  const [tried, setTried] = useState(false);
  const kind =
    action.type === 'plugin'
      ? kinds.find(({ plugin, key }) => plugin === action.plugin && key === action.action)
      : undefined;
  const isMissing =
    action.type === 'tags'
      ? !action.add.length && !action.remove.length
      : action.type === 'segment'
        ? !action.segment
        : action.type === 'colleague'
          ? !action.user
          : action.type === 'person'
            ? !action.email
            : action.type === 'score'
              ? !isFinished(action.changes)
              : !!kind?.fields.some(
                  ({ key, required }) => required && !action.settings[key]?.trim(),
                );
  const needed = (isEmpty: boolean) => (tried && isEmpty ? text.needed : undefined);
  const select = (names: Named[]) => names.map(({ id, name }) => ({ value: id, label: name }));

  let fields: ReactNode;
  if (action.type === 'tags') {
    fields = (
      <>
        <TagField
          label={text.tagsToAdd}
          hint={text.tagsHint}
          error={needed(isMissing)}
          values={action.add}
          suggestions={choices.tags}
          onChange={(add) => setAction({ ...action, add, remove: without(action.remove, add) })}
        />
        <TagField
          label={text.tagsToRemove}
          values={action.remove}
          suggestions={choices.tags}
          onChange={(remove) => setAction({ ...action, remove, add: without(action.add, remove) })}
        />
      </>
    );
  } else if (action.type === 'segment') {
    fields = (
      <>
        <SelectField
          label={text.way}
          options={(['in', 'out'] as const).map((value) => ({ value, label: text.ways[value] }))}
          value={action.way}
          onChange={(way) => setAction({ ...action, way: way as 'in' | 'out' })}
        />
        {choices.segments.length ? (
          <SelectField
            label={text.segment}
            hint={text.segmentHint}
            error={needed(isMissing)}
            placeholder={text.choose}
            options={select(choices.segments)}
            value={action.segment}
            onChange={(segment) => setAction({ ...action, segment })}
          />
        ) : (
          <Notice title={text.noSegments} />
        )}
      </>
    );
  } else if (action.type === 'score') {
    fields = (
      <ScoreChangeFields
        changes={action.changes}
        scores={choices.scores}
        isWrong={tried}
        onChange={(changes) => setAction({ ...action, changes })}
      />
    );
  } else if (action.type === 'colleague') {
    fields = (
      <>
        <SelectField
          label={text.colleague}
          hint={text.colleagueHint}
          error={needed(isMissing)}
          placeholder={text.choose}
          options={select(choices.colleagues)}
          value={action.user}
          onChange={(user) => setAction({ ...action, user })}
        />
        <Switch
          label={text.answers}
          hint={text.answersHint}
          on={!!action.answers}
          onChange={(on) => setAction({ ...action, answers: on || undefined })}
        />
      </>
    );
  } else if (action.type === 'person') {
    fields = choices.emails.length ? (
      <ChoiceField
        label={text.chosenEmail}
        hint={text.emailHint}
        error={needed(isMissing)}
        placeholder={text.choose}
        options={select(choices.emails)}
        value={action.email ?? ''}
        onChange={(email) => setAction({ ...action, email })}
      />
    ) : (
      <Notice title={text.noEmails}>{text.noEmailsText}</Notice>
    );
  } else {
    fields = kind?.fields.map(({ key, title, required }) => (
      <Field
        key={key}
        label={title}
        autoComplete="off"
        maxLength={2000}
        error={needed(required && !action.settings[key]?.trim())}
        value={action.settings[key] ?? ''}
        onChange={({ target }) =>
          setAction({ ...action, settings: { ...action.settings, [key]: target.value } })
        }
      />
    ));
  }
  const hasNothing =
    (action.type === 'segment' && !choices.segments.length) ||
    (action.type === 'person' && !choices.emails.length) ||
    (action.type === 'score' &&
      !choices.scores.length &&
      !action.changes.some(({ score }) => score));
  const needsContact =
    action.type === 'plugin'
      ? kind?.needsContact
      : action.type === 'segment' || action.type === 'score';

  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={() => (isMissing ? setTried(true) : onSave(action))}
      title={action.type === 'plugin' ? (kind?.title ?? action.name) : text.kinds[action.type]}
      intro={
        action.type === 'person' ? text.replyText : needsContact ? text.needsContact : undefined
      }
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button disabled={hasNothing}>{text.save}</Button>
        </>
      }
    >
      <Stack>{fields}</Stack>
    </Dialog>
  );
}

/** Tags do not look at capitals. */
const without = (tags: string[], others: string[]) =>
  tags.filter((tag) => !others.some((other) => other.toLowerCase() === tag.toLowerCase()));
