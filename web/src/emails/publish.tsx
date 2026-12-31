import { useState } from 'react';

import { useMergeFields } from '@vocator/plugin-kit/screen';
import { Button, Dialog, Field, Notice, useLanguage, useWords } from '@vocator/ui-kit';

import type { PublishWarning } from '../../../server/src/email-warnings.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { emailWords } from './words.ts';

export type { PublishWarning };

interface Props {
  number: string;
  /** What to look at first. Whoever goes on publishes the email with it. */
  warnings: PublishWarning[];
  isMarketing: boolean;
  onClose: () => void;
  /** Closes it, and goes to a place in the email. */
  onGo: (at: string) => void;
  onPublish: (note: string) => Promise<void>;
}

/** Asks what is new in this version, below the warnings about it. */
export function Publish({ number, warnings, isMarketing, onClose, onGo, onPublish }: Props) {
  const text = useWords(emailWords);
  const own = useWords(words);
  const [note, setNote] = useState('');
  const { busy, run, problem } = useTask();
  const hasWarnings = warnings.length > 0;
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={() => run(() => onPublish(note))}
      title={hasWarnings ? text.warningsTitle(number) : text.publishTitle(number)}
      intro={hasWarnings ? text.warningsText : text.publishText}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {hasWarnings ? text.backToEmail : own.cancel}
          </Button>
          <Button busy={busy}>{hasWarnings ? text.publishAnyway : text.publish}</Button>
        </>
      }
    >
      {hasWarnings && (
        <ul className="flex flex-col gap-2">
          {warnings.map((warning) => (
            <li key={warning.keys.join()}>
              <Warning {...{ warning, isMarketing, onGo }} />
            </li>
          ))}
        </ul>
      )}
      <Field
        label={text.whatIsNew}
        hint={text.whatIsNewHint}
        error={problem}
        autoComplete="off"
        height={44}
        maxLength={200}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
    </Dialog>
  );
}

interface WarningProps extends Pick<Props, 'isMarketing' | 'onGo'> {
  warning: PublishWarning;
}

function Warning({ warning, isMarketing, onGo }: WarningProps) {
  const text = useWords(emailWords);
  const { language, locale, number } = useLanguage();
  const fields = useMergeFields();
  const nameOf = (id: string) => fields.find((field) => field.id === id)?.label ?? id;
  if (warning.kind === 'no-default') {
    const found = warning.fields.map(({ field, at }) => ({
      ...{ field, at, name: `\u2068${nameOf(field)}\u2069` },
    }));
    const names = new Intl.ListFormat(locale).format(found.map(({ name }) => name));
    return (
      <Notice stacked tone="wait">
        <p>{text.noDefault(names, found.length)}</p>
        {found.map(({ field, at, name }) => (
          <GoTo key={field} onClick={() => onGo(at)}>
            {text.goToPlace(name)}
          </GoTo>
        ))}
      </Notice>
    );
  }
  const { at } = warning;
  const words = (parts: string[]) =>
    new Intl.ListFormat(locale).format(parts.map((part) => `\u2068${part}\u2069`));
  const place = at === 'subject' ? text.subject : at === 'preview' ? text.previewLine : text.editor;
  return (
    <Notice stacked tone="wait">
      <p>
        {warning.kind === 'too-large'
          ? text.tooLargeForGmail(number(Math.round(warning.size / 1024)), isMarketing)
          : warning.kind === 'open-link'
            ? text.openLink(
                words([nameOf(warning.field)]),
                words(warning.forms),
                warning.forms.length,
              )
            : `\u2068${warning.plugin}\u2069: ${warning.texts?.[language] ?? warning.text}`}
      </p>
      <GoTo onClick={() => onGo(at)}>{text.goToPlace(place)}</GoTo>
    </Notice>
  );
}

function GoTo({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="me-4 min-h-6 text-start underline underline-offset-3 outline-on-warning-tint max-sm:min-h-11"
    >
      {children}
    </button>
  );
}
