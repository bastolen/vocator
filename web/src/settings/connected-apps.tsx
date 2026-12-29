import { WebhooksLogoIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { api, useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  DeleteDialog,
  IconTile,
  List,
  ListItem,
  Section,
  toast,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { useTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';

/** An app that acts for a user. */
export interface Connection {
  appId: string;
  app: string;
  userId: string;
  user: string;
  since: string;
  lastUsedAt: string | null;
}

/** The apps that work in Vocator for this person. */
export function ConnectedApps() {
  const text = useWords(words);
  const answer = useApi<Connection[]>('/connect/apps');
  const [leaving, setLeaving] = useState<Connection>();
  return (
    <Section title={text.connectedApps} intro={text.connectedAppsText}>
      <Content {...answer} empty={<p className="text-text-muted">{text.noConnectedApps}</p>}>
        {(apps) => (
          <List>
            {apps.map((one) => (
              <ListItem
                key={one.appId}
                before={<IconTile icon={WebhooksLogoIcon} />}
                title={one.app}
                detail={<Since {...one} />}
                after={
                  <Button
                    kind="second"
                    size="small"
                    aria-label={text.disconnectApp(one.app)}
                    onClick={() => setLeaving(one)}
                  >
                    {text.disconnect}
                  </Button>
                }
              />
            ))}
          </List>
        )}
      </Content>
      {leaving && (
        <DisconnectDialog
          path={`/connect/apps/${leaving.appId}`}
          title={text.disconnectTitle(leaving.app)}
          done={text.disconnected(leaving.app)}
          onClose={() => setLeaving(undefined)}
          onDone={answer.reload}
        >
          {text.disconnectText}
        </DisconnectDialog>
      )}
    </Section>
  );
}

/** Since when, and when the app last did something for this user. */
export function Since({ since, lastUsedAt }: Pick<Connection, 'since' | 'lastUsedAt'>) {
  const text = useWords(words);
  const { date } = useLanguage();
  const when = useWhen();
  return (
    <>
      {text.connectedSince(date(since, { dateStyle: 'long' }))}
      {' · '}
      {lastUsedAt ? text.usedAt(when.moment(lastUsedAt)) : text.notUsedYet}
    </>
  );
}

export function DisconnectDialog({
  path,
  title,
  done,
  children,
  onClose,
  onDone,
}: {
  path: string;
  title: string;
  /** What to say when it worked. */
  done: string;
  children: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const text = useWords(words);
  const { busy, run, problem } = useTask();
  return (
    <DeleteDialog
      open
      busy={busy}
      title={title}
      deleteLabel={text.disconnect}
      onClose={onClose}
      onDelete={async () => {
        if (!(await run(() => api(path, { method: 'DELETE' })))) {
          return;
        }
        toast({ title: done });
        onClose();
        onDone();
      }}
    >
      {problem ?? children}
    </DeleteDialog>
  );
}
