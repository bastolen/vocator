import { useState, type ComponentProps } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import { Code, Field, QrCode, useWords } from '@vocator/ui-kit';

import { sure } from './sure.ts';
import { useTask } from './use-task.ts';
import { words } from './words.ts';

interface NewApp {
  secret: string;
  /** The same, for a QR code. */
  uri: string;
}

/** Adds an authenticator app: first a secret for the app, then a code to prove that it works. */
export function useNewApp(onAdded: (backupCodes?: string[]) => void) {
  const text = useWords(words);
  const [app, setApp] = useState<NewApp>();
  const [code, setCode] = useState('');
  const { busy, run, error, problem, clear } = useTask();

  const start = () =>
    run(async () => {
      const reason = { text: text.reasonApp, action: text.goOn };
      const made = await api<NewApp>('/security/app', { json: {}, reason });
      setCode('');
      setApp(made);
    });

  const confirm = () =>
    run(async () => {
      const reason = { text: text.reasonApp, action: text.goOn };
      const json = { code: code.replace(/\s/g, '') };
      const { backupCodes } = await api<{ backupCodes?: string[] }>('/security/app/confirm', {
        json,
        reason,
      });
      setApp(undefined);
      onAdded(backupCodes);
    });

  function stop() {
    setApp(undefined);
    clear();
  }

  const fields = app && (
    <>
      <div className="flex justify-center rounded-card bg-surface-tint p-5">
        <QrCode value={app.uri} label={text.qrCode} />
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="text-small text-text-muted">{text.noCamera}</p>
        <Code>{sure(app.secret.match(/.{1,4}/g)).join(' ')}</Code>
      </div>
      <CodeField label={text.codeOfApp} value={code} onType={setCode} error={problem} />
    </>
  );
  return { app, fields, busy, error, problem, start, confirm, stop };
}

/** A code of six numbers. A phone offers the one that just came in. */
export function CodeField({
  onType,
  ...props
}: Omit<ComponentProps<typeof Field>, 'onChange'> & { onType: (code: string) => void }) {
  return (
    <Field
      dir="ltr"
      height={44}
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={9}
      required
      {...props}
      onChange={(event) => onType(event.target.value)}
    />
  );
}

/** The codes that someone gets once, to keep. */
export function BackupCodes({ codes }: { codes: string[] }) {
  const text = useWords(words);
  return <Code label={text.copyCodes}>{codes.join('\n')}</Code>;
}
