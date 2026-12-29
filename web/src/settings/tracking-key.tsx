import { KeyIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api } from '@vocator/plugin-kit/screen';
import {
  Button,
  Code,
  DeleteDialog,
  Dialog,
  Notice,
  Section,
  TextLink,
  useWords,
} from '@vocator/ui-kit';

import type { TrackingData } from '../../../server/src/tracking-routes.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { trackingWords } from './tracking-words.ts';

const help = 'https://docs.vocator.app/use/website-tracking/#signed-in-customers';

/** The key with which a website signs who a customer is. Only administrators get it. */
export function SignedIn({ data, reload }: { data: TrackingData; reload: () => void }) {
  const text = useWords(trackingWords);
  const common = useWords(words);
  const [open, setOpen] = useState<'new' | 'delete'>();
  const [made, setMade] = useState<string>();
  const { busy, run, problem, clear } = useTask();
  if (!data.key) {
    return null;
  }
  const { isThere, inEnv } = data.key;
  const close = () => {
    clear();
    setOpen(undefined);
  };
  const make = () =>
    run(async () => {
      const reason = { text: text.reasonKey, action: text.makeKey };
      const { key } = await api<{ key: string }>('/tracking/key', { method: 'POST', reason });
      setOpen(undefined);
      setMade(key);
    });
  const remove = async () => {
    const reason = { text: text.deleteKeyText, action: text.deleteKey };
    if (await run(() => api('/tracking/key', { method: 'DELETE', reason }))) {
      close();
      reload();
    }
  };
  return (
    <Section title={text.signedIn} intro={text.signedInIntro}>
      <p>
        <TextLink to={help}>{text.signedInHow}</TextLink>
      </p>
      {!open && problem && <Notice tone="bad" title={problem} />}
      {inEnv ? (
        <Notice>{common.fromEnv('TRACKING_KEY')}</Notice>
      ) : (
        <>
          <p className="text-text-muted">{isThere ? text.hasKey : text.noKey}</p>
          <div className="flex flex-wrap gap-3">
            <Button
              kind="second"
              icon={KeyIcon}
              busy={busy && !open}
              onClick={() => (isThere ? setOpen('new') : make())}
            >
              {isThere ? text.newKey : text.makeKey}
            </Button>
            {isThere && (
              <Button kind="quiet" onClick={() => setOpen('delete')}>
                {text.deleteKey}
              </Button>
            )}
          </div>
        </>
      )}
      {open === 'new' && (
        <Dialog
          open
          title={text.newKeyTitle}
          intro={text.newKeyText}
          onClose={close}
          onSubmit={make}
          actions={
            <>
              <Button type="button" kind="second" onClick={close}>
                {text.cancel}
              </Button>
              <Button busy={busy}>{text.makeKey}</Button>
            </>
          }
        >
          {problem && <Notice tone="bad" title={problem} />}
        </Dialog>
      )}
      {open === 'delete' && (
        <DeleteDialog
          open
          busy={busy}
          title={text.deleteKeyTitle}
          deleteLabel={text.deleteKey}
          onClose={close}
          onDelete={remove}
        >
          {problem ?? text.deleteKeyText}
        </DeleteDialog>
      )}
      {made && (
        <Dialog
          open
          width="medium"
          icon={KeyIcon}
          title={text.keyTitle}
          intro={text.keyText}
          onClose={() => {
            setMade(undefined);
            reload();
          }}
          actions={
            <Button
              onClick={() => {
                setMade(undefined);
                reload();
              }}
            >
              {text.keyDone}
            </Button>
          }
        >
          <Code label={text.copyKey}>{made}</Code>
          <p className="text-text-muted">{text.keySafe}</p>
        </Dialog>
      )}
    </Section>
  );
}
