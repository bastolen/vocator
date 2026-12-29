import { BellSimpleIcon, MegaphoneIcon } from '@phosphor-icons/react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { api } from '@vocator/plugin-kit/screen';
import { Button, Dialog, Field, Glyph, Radios, toast, useWords } from '@vocator/ui-kit';

import type { EmailKind } from '../../../server/src/unsubscribing.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import type { Draft } from './draft.ts';
import { emailWords } from './words.ts';

const kinds = ['marketing', 'service'] as const satisfies EmailKind[];

/** Whether an email is marketing or service. Nobody can change it later. */
export function KindField({
  value,
  onChange,
}: {
  value: EmailKind;
  onChange: (kind: EmailKind) => void;
}) {
  const text = useWords(emailWords);
  return (
    <div>
      <Radios
        label={text.kind}
        value={value}
        onChange={onChange}
        options={kinds.map((kind) => ({
          ...{ value: kind, label: text.emailKinds[kind], detail: text.kindDetails[kind] },
        }))}
      />
      <p className="mt-2 text-small text-text-muted">{text.kindHint}</p>
    </div>
  );
}

/** Which kind an email is, under its name. */
export function KindOf({ kind }: { kind: EmailKind }) {
  const text = useWords(emailWords);
  return (
    <span className="inline-flex items-center gap-1.5">
      <Glyph icon={kind === 'marketing' ? MegaphoneIcon : BellSimpleIcon} size={16} />
      {text.emailKinds[kind]}
    </span>
  );
}

/** Asks for the name of a copy, and for its kind, because that cannot change later. */
export function CopyEmail({
  id,
  name: copied,
  kind: before,
  draft,
  onClose,
}: {
  id: string;
  name: string;
  kind: EmailKind;
  /** When the email is open. It is saved first, so the copy has everything. */
  draft?: Draft;
  onClose: () => void;
}) {
  const text = useWords(emailWords);
  const own = useWords(words);
  const navigate = useNavigate();
  const [name, setName] = useState(text.copyOf(copied).slice(0, 200));
  const [kind, setKind] = useState(before);
  const { busy, run, problem } = useTask();
  const copy = () =>
    run(async () => {
      // When the draft cannot be saved, the page behind this says why.
      if (draft && !(await draft.flush())) {
        return onClose();
      }
      const made = await api<{ id: string }>(`/emails/${id}/copy`, { json: { name, kind } });
      onClose();
      void navigate(`/emails/${made.id}`);
      toast({ title: text.copied(name.trim()) });
    });
  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={copy}
      title={text.copy}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {own.cancel}
          </Button>
          <Button busy={busy}>{text.copy}</Button>
        </>
      }
    >
      <Field
        label={text.name}
        hint={text.nameHint}
        error={problem}
        autoComplete="off"
        height={44}
        maxLength={200}
        autoFocus
        required
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <KindField value={kind} onChange={setKind} />
    </Dialog>
  );
}
