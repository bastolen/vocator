import { useApi } from '@vocator/plugin-kit/screen';
import { Field, SelectField, Stack, TextArea, useLanguage, useWords } from '@vocator/ui-kit';

import type { Theme } from '../../../server/src/email-style.ts';
import {
  formTextKeys,
  type FormAction,
  stepTextKeys,
  type FormAfter,
  type FormSending,
  type FormTexts,
} from '../../../server/src/form-content.ts';
import type { FormProblem } from '../../../server/src/form-problems.ts';
import { styleWords } from '../emails/style-words.ts';
import { PictureField } from '../pictures/picture-field.tsx';
import { actionWords } from './action-words.ts';
import { ActionsButton } from './form-actions.tsx';
import { MoreDialog } from './more-dialog.tsx';
import { formWords } from './words.ts';

interface Look {
  theme?: string;
  look?: 'website';
}

/** How the form looks on a website. */
function LookChoice({
  theme,
  look,
  themeName,
  isThemeDeleted,
  onLook,
}: Look & { themeName: string; isThemeDeleted: boolean; onLook: (change: Look) => void }) {
  const text = useWords(formWords);
  const own = useWords(styleWords);
  const { language } = useLanguage();
  const { data } = useApi<{ themes: { id: string | null; theme: Theme }[] }>('/themes');
  const themes = (data?.themes ?? []).map(({ id, theme }) => ({
    value: id ?? '',
    label: id ? (theme.names?.[language] ?? theme.name) : own.noTheme,
  }));
  const isKnown = themes.some(({ value }) => value === (theme ?? ''));
  return (
    <>
      <SelectField
        label={text.look}
        hint={look ? text.lookHint : undefined}
        options={(['theme', 'website'] as const).map((value) => ({
          value,
          label: text.looks[value],
        }))}
        value={look ?? 'theme'}
        onChange={(value) => onLook({ look: value === 'website' ? value : undefined })}
      />
      {/* Without other themes there is nothing to choose. */}
      {(themes.length > 1 || theme) && (
        <SelectField
          label={own.theme}
          hint={isThemeDeleted ? text.themeDeleted : undefined}
          options={themes}
          value={isKnown ? (theme ?? '') : undefined}
          placeholder={themeName}
          onChange={(id) => onLook({ theme: id || undefined })}
        />
      )}
    </>
  );
}

/** What visitors read while they fill in the form. */
export const messages = formTextKeys.filter(
  (key) => key !== 'submit' && !(stepTextKeys as readonly string[]).includes(key),
);

/** The look, the text of the button, what happens after sending, and what visitors read in between. */
export function FormSettings({
  texts,
  after,
  sending = {},
  actions = [],
  hasSteps,
  problems,
  say,
  onChange,
  onAfter,
  onSending,
  onActions,
  ...look
}: {
  texts: FormTexts;
  after: FormAfter;
  sending?: FormSending;
  actions?: FormAction[];
  /** Without steps, nobody sees the texts for those. */
  hasSteps: boolean;
  problems: FormProblem[];
  say: (problem: FormProblem) => string;
  onChange: (change: Partial<FormTexts>) => void;
  onAfter: (change: Partial<FormAfter>) => void;
  /** Gives nothing when there is no text and no picture any more. */
  onSending: (sending: FormSending | undefined) => void;
  onActions: (actions: FormAction[]) => void;
} & Parameters<typeof LookChoice>[0]) {
  const text = useWords(formWords);
  const own = useWords(actionWords);
  const buttons = ['submit', ...(hasSteps ? stepTextKeys : [])] as const;
  const errorAt = (place: string) => {
    const problem = problems.find(({ at }) => at === place);
    return problem && say(problem);
  };
  const fieldOf = (key: (typeof formTextKeys)[number]) => {
    const places = texts[key].match(/\{(least|most|steps?)\}/g) ?? [];
    return {
      name: `texts-${key}`,
      label: text.texts[key],
      hint: places.length ? text.placeOfNumber(places) : undefined,
      error: errorAt(`texts-${key}`),
      maxLength: 500,
      value: texts[key],
      onChange: ({ target }: { target: { value: string } }) => onChange({ [key]: target.value }),
    };
  };
  const changeSending = (change: FormSending) => {
    const { text, picture } = { ...sending, ...change };
    onSending(text || picture ? { text: text || undefined, picture } : undefined);
  };
  return (
    <Stack>
      <LookChoice {...look} />
      {buttons.map((key) => (
        <Field key={key} autoComplete="off" {...fieldOf(key)} />
      ))}
      <h3 className="mt-2 font-semibold">{text.sending}</h3>
      <Field
        name="sending-text"
        autoComplete="off"
        label={text.sendingText}
        hint={text.sendingHint}
        placeholder={text.sendingExample}
        maxLength={200}
        value={sending.text ?? ''}
        onChange={({ target }) => changeSending({ text: target.value })}
      />
      <div data-sending-picture>
        <PictureField
          background
          label={text.sendingPicture}
          value={sending.picture ? { picture: sending.picture } : undefined}
          error={errorAt('sending-picture')}
          onChange={(value) => changeSending({ picture: value?.picture })}
        />
      </div>
      <h3 className="mt-2 font-semibold">{own.title}</h3>
      <SelectField
        label={text.after}
        options={(['message', 'page'] as const).map((value) => ({
          value,
          label: text.afterKinds[value],
        }))}
        value={after.type}
        onChange={(type) => onAfter({ type: type as FormAfter['type'] })}
      />
      {after.type === 'message' ? (
        <TextArea
          rows={3}
          name="after-text"
          label={text.afterText}
          error={errorAt('after-text')}
          maxLength={2000}
          value={after.text}
          onChange={({ target }) => onAfter({ text: target.value })}
        />
      ) : (
        <Field
          name="after-link"
          type="url"
          dir="ltr"
          autoComplete="off"
          placeholder="https://"
          label={text.afterLink}
          hint={text.afterLinkHint}
          error={errorAt('after-link')}
          maxLength={2000}
          value={after.link}
          onChange={({ target }) => onAfter({ link: target.value })}
        />
      )}
      <ActionsButton
        actions={actions}
        errorOf={(id) => errorAt(`action-${id}`)}
        onChange={onActions}
      />
      <MoreDialog
        large
        label={text.messages}
        name="messages"
        about={text.messagesHint}
        error={messages.map((key) => errorAt(`texts-${key}`)).find(Boolean)}
        button={text.editMessages}
        intro={text.messagesHint}
      >
        {messages.map((key) => (
          <TextArea key={key} rows={2} {...fieldOf(key)} />
        ))}
      </MoreDialog>
    </Stack>
  );
}
