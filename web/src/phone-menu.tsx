import { CaretRightIcon, GearSixIcon } from '@phosphor-icons/react';
import { NavLink, useLocation, useNavigate } from 'react-router';

import { useUser } from '@vocator/plugin-kit/screen';
import { Avatar, Dialog, FindField, Glyph, TabBar, useWords, type Icon } from '@vocator/ui-kit';

import { useSettings } from './settings/settings-pages.tsx';
import { isOneScreen, type MenuCategory } from './use-menu.ts';
import { words } from './words.ts';

const openMenu = { menu: true };

/**
 * The menu on a phone: a button in the bar at the bottom, and a dialog that comes up from there.
 * An open menu is a step in the history, so the back gesture closes it on every phone.
 */
export function PhoneMenu({
  categories,
  onFind,
}: {
  categories: MenuCategory[];
  /** Opens the search, which takes the place of the menu. */
  onFind: () => void;
}) {
  const text = useWords(words);
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const open = Boolean(state?.menu);
  // What people use most. Everything is in the menu.
  const inBar = categories
    .flatMap(({ items }) => items)
    .filter(({ to }) => ['/', '/contacts', '/segments', '/emails'].includes(to));
  return (
    <>
      <TabBar
        items={inBar}
        menu={{ open, onOpen: () => navigate({ pathname, search, hash }, { state: openMenu }) }}
      />
      {/* After choosing a screen the menu is closed already, and the dialog only says so. */}
      <Dialog open={open} onClose={() => open && navigate(-1)} title={text.menu}>
        {open && (
          <>
            <FindField onClick={onFind} />
            <MenuScreens categories={categories} />
          </>
        )}
      </Dialog>
    </>
  );
}

function MenuScreens({ categories }: { categories: MenuCategory[] }) {
  const text = useWords(words);
  const user = useUser();
  const hasSettings = useSettings().length > 0;
  return (
    <nav aria-label={text.menu} className="flex flex-col gap-4">
      <NavLink
        to="/settings/account"
        replace
        className="flex items-center gap-3 rounded-card bg-surface-tint px-3.5 py-3 text-text no-underline"
      >
        <Avatar name={user.name} size={46} />
        <span className="min-w-0 grow">
          <span className="block text-base font-semibold">
            <bdi>{user.name}</bdi>
          </span>
          <span className="text-small text-text-muted">{text.yourAccount}</span>
        </span>
        <Glyph mirror icon={CaretRightIcon} size={16} className="text-text-muted" />
      </NavLink>
      {categories.map((category, index) => (
        // eslint-disable-next-line react/no-array-index-key -- A row has nothing of its own that stays the same while someone types.
        <section key={index}>
          <h3 className={isOneScreen(category) ? 'sr-only' : 'text-lg font-semibold'}>
            <bdi>{category.title}</bdi>
          </h3>
          <Screens items={category.items} />
        </section>
      ))}
      {hasSettings && (
        <Screens items={[{ to: '/settings', title: text.settings, icon: GearSixIcon }]} />
      )}
    </nav>
  );
}

interface Screen {
  to: string;
  title: string;
  icon: Icon;
  /** Without it, the address decides. */
  on?: boolean;
}

function Screens({ items }: { items: Screen[] }) {
  if (!items.length) {
    return null;
  }
  return (
    <ul className="divide-y divide-line">
      {items.map(({ to, title, icon, on }) => (
        <li key={to}>
          <NavLink
            to={to}
            replace
            aria-current={on === false ? 'false' : 'page'}
            className="flex min-h-[50px] items-center gap-3 rounded-control text-base font-semibold text-text no-underline aria-[current=page]:text-link"
          >
            <Glyph icon={icon} size={20} className="text-link" />
            <span className="grow">
              <bdi>{title}</bdi>
            </span>
            <Glyph mirror icon={CaretRightIcon} size={15} className="text-text-muted" />
          </NavLink>
        </li>
      ))}
    </ul>
  );
}
