import { useEffect, useRef, useState } from 'react';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import { Button, Content, Dialog, Field, Notice, toast, useWords } from '@vocator/ui-kit';

import { useQuickTask, useTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { Address } from './address.tsx';

interface OwnRequest {
  id: string;
  email: string;
  requestedAt: string;
}

const path = '/account/email-request';

/** The open request of this person. */
export const useOwnRequest = () => useApi<{ request: OwnRequest | null }>(path);

/** Under the email address, for someone who has to ask for another one. `onAsk` opens the dialog. */
export function EmailRequest({
  own,
  onAsk,
}: {
  own: ReturnType<typeof useOwnRequest>;
  onAsk: () => void;
}) {
  const text = useWords(words);
  const when = useWhen();
  const mayChange = useUser().may('users.edit');
  const quickly = useQuickTask();

  // The button that someone used makes place for something else, so the keyboard goes on from here.
  const area = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(undefined);
  const request = own.data?.request;
  const id = request === undefined ? undefined : (request?.id ?? null);
  useEffect(() => {
    if (id === undefined) {
      return;
    }
    if (shown.current !== undefined && shown.current !== id) {
      area.current?.focus();
    }
    shown.current = id;
  }, [id]);

  const withdraw = () =>
    quickly(async () => {
      await api(path, { method: 'DELETE' });
      own.reload();
      toast({ title: text.requestWithdrawn });
    });

  // Someone who may change it themselves only sees a request from before that.
  if (mayChange && !request) {
    return null;
  }
  return (
    <div ref={area} tabIndex={-1} className="w-full rounded-control outline-none">
      <Content {...own} kind="text">
        {({ request }) =>
          request ? (
            <Notice title={text.requestOpen} stacked>
              <span className="block">
                {text.requestedFor} <Address>{request.email}</Address>
              </span>
              <span className="block text-text-muted">
                {text.requestWaits(when.day(request.requestedAt))}
              </span>
              <Button
                type="button"
                kind="second"
                size="small"
                aria-label={text.withdrawRequest}
                onClick={withdraw}
                className="mt-3"
              >
                {text.withdraw}
              </Button>
            </Notice>
          ) : (
            <Button type="button" kind="second" onClick={onAsk}>
              {text.requestEmail}
            </Button>
          )
        }
      </Content>
    </div>
  );
}

/** Goes outside the form of the account, because a form cannot be in another one. */
export function RequestDialog({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const text = useWords(words);
  const [email, setEmail] = useState('');
  const { busy, run, problem } = useTask();

  async function send() {
    const reason = { text: text.reasonRequestEmail, action: text.sendRequest };
    if (await run(() => api(path, { json: { email }, reason }))) {
      onSent();
      toast({ title: text.requestSent });
    }
  }

  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={send}
      title={text.requestEmail}
      intro={text.requestEmailText}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button busy={busy}>{text.sendRequest}</Button>
        </>
      }
    >
      <Field
        label={text.newEmail}
        type="email"
        autoComplete="off"
        height={44}
        autoFocus
        required
        value={email}
        error={problem}
        onChange={(event) => setEmail(event.target.value)}
      />
    </Dialog>
  );
}
