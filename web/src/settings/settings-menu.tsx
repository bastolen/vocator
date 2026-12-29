import { CaretRightIcon } from '@phosphor-icons/react';
import { Link, Navigate } from 'react-router';

import { useApi, useUser } from '@vocator/plugin-kit/screen';
import { Avatar, Glyph, Page, SideMenu, useLanguage, useWords } from '@vocator/ui-kit';

import { words } from '../words.ts';
import { useAccountPage, useSettings } from './settings-pages.tsx';

export function SettingsMenu() {
  const text = useWords(words);
  const user = useUser();
  const { to, title } = useAccountPage();
  const account = { to, title, withBelow: true, before: <Avatar name={user.name} size={22} /> };
  return (
    <SideMenu
      label={text.settings}
      groups={[
        { items: [account] },
        ...useSettings().map((group) => ({
          title: group.title,
          items: group.pages.map((page) => ({
            ...{ to: page.to, title: page.title, icon: page.icon },
            withBelow: !page.isAlone,
          })),
        })),
      ]}
    />
  );
}

/** All settings on a phone, where the menu does not fit next to a page. */
export function SettingsIndex() {
  const text = useWords(words);
  const groups = useSettings();
  if (!groups.length) {
    return <Navigate to="/settings/account" replace />;
  }
  return (
    <Page title={text.settings}>
      {groups.map(({ title, pages }) => (
        <section key={title}>
          <h2 className="text-small font-semibold text-text-muted">{title}</h2>
          <ul className="divide-y divide-line">
            {pages.map((page) => (
              <li key={page.id}>
                <Link
                  to={page.to}
                  className="flex min-h-[50px] items-center gap-3 rounded-control text-base font-semibold text-text no-underline"
                >
                  <Glyph icon={page.icon} size={20} className="text-link" />
                  <span className="grow">{page.title}</span>
                  {page.tabs.some(({ to }) => to === '/settings/users') && <UserCount />}
                  <Glyph mirror icon={CaretRightIcon} size={15} className="text-text-muted" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Page>
  );
}

function UserCount() {
  const text = useWords(words);
  const { number } = useLanguage();
  const users = useApi<unknown[]>('/users').data;
  return (
    users && (
      <span className="text-small font-normal text-text-muted">
        {text.peopleCount(users.length, number(users.length))}
      </span>
    )
  );
}
