import { UsersIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import { Avatar, Button, Content, Empty, List, ListItem, Notice, useWords } from '@vocator/ui-kit';

import { DisconnectDialog, Since, type Connection } from '../settings/connected-apps.tsx';
import { words } from '../words.ts';
import type { App } from './apps.ts';
import { appWords } from './words.ts';

/** The people that an app with OAuth works for. */
export function AppUsers({ app }: { app: App }) {
  const text = useWords(appWords);
  const common = useWords(words);
  const { admin } = useUser();
  // Without the permission to see users, there are no names.
  const answer = useApi<{ users: Connection[] | null }>(`/apps/${app.id}/users`);
  const [leaving, setLeaving] = useState<Connection>();
  const users = answer.data?.users;
  return (
    <div className="flex max-w-[760px] flex-col gap-4">
      <Content
        {...answer}
        state={users?.length === 0 ? 'empty' : answer.state}
        empty={
          <Empty icon={UsersIcon} title={text.noUsers}>
            {text.noUsersText}
          </Empty>
        }
      >
        {({ users }) =>
          users ? (
            <>
              <p className="text-text-muted">{text.usersText}</p>
              <List>
                {users.map((one) => (
                  <ListItem
                    key={one.userId}
                    before={<Avatar name={one.user} size={36} />}
                    title={one.user}
                    detail={<Since {...one} />}
                    after={
                      admin && (
                        <Button
                          kind="second"
                          size="small"
                          aria-label={common.disconnectApp(one.user)}
                          onClick={() => setLeaving(one)}
                        >
                          {common.disconnect}
                        </Button>
                      )
                    }
                  />
                ))}
              </List>
            </>
          ) : (
            <Notice title={text.usersHidden(app.users)} />
          )
        }
      </Content>
      {leaving && (
        <DisconnectDialog
          path={`/apps/${app.id}/users/${leaving.userId}`}
          title={text.disconnectTitle(leaving.user, app.name)}
          done={text.disconnected(leaving.user)}
          onClose={() => setLeaving(undefined)}
          onDone={answer.reload}
        >
          {text.disconnectText}
        </DisconnectDialog>
      )}
    </div>
  );
}
