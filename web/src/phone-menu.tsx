import {
  CaretRightIcon,
  EnvelopeSimpleIcon,
  PuzzlePieceIcon,
  SquaresFourIcon,
} from '@phosphor-icons/react'
import { useApi, useUser } from '@vocator/plugin-kit/screen'
import { Avatar, Dialog, Glyph, TabBar, useLanguage, useWords, type Icon } from '@vocator/ui-kit'
import type { ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router'
import { useSecurityItem, useSettings } from './settings/settings-menu.tsx'
import { words } from './words.ts'

const openMenu = { menu: true }

/**
 * The menu on a phone: a button in the bar at the bottom, and a dialog that comes up from there.
 * An open menu is a step in the history, so the back gesture closes it on every phone.
 */
export function PhoneMenu({ pluginItems }: { pluginItems: { to: string; title: string }[] }) {
  const text = useWords(words)
  const { pathname, search, state } = useLocation()
  const navigate = useNavigate()
  const { may } = useUser()
  const open = Boolean(state?.menu)
  const emails = {
    to: '/emails',
    title: text.emails,
    icon: EnvelopeSimpleIcon,
    on: pathname.startsWith('/emails'),
  }
  const patterns = {
    to: '/patterns',
    title: text.patterns,
    icon: SquaresFourIcon,
    on: pathname.startsWith('/patterns'),
  }
  return (
    <>
      <TabBar
        items={[
          ...(may('emails.view') ? [emails] : []),
          ...(may('patterns.view') ? [patterns] : []),
        ]}
        menu={{ open, onOpen: () => navigate({ pathname, search }, { state: openMenu }) }}
      />
      {/* After choosing a screen the menu is closed already, and the dialog only says so. */}
      <Dialog open={open} onClose={() => open && navigate(-1)} title={text.menu}>
        {open && <MenuScreens pluginItems={pluginItems} />}
      </Dialog>
    </>
  )
}

function MenuScreens({ pluginItems }: { pluginItems: { to: string; title: string }[] }) {
  const text = useWords(words)
  const user = useUser()
  const security = useSecurityItem()
  const settings = useSettings().flatMap((group) => group.items)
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
      <Screens items={[security]} />
      <Screens items={pluginItems.map((item) => ({ ...item, icon: PuzzlePieceIcon }))} />
      {settings.length > 0 && (
        <section>
          <h3 className="text-lg font-semibold">{text.settings}</h3>
          <Screens
            items={settings.map((item) => ({
              ...item,
              after: item.to === '/settings/users' && <UserCount />,
            }))}
          />
        </section>
      )}
    </nav>
  )
}

function UserCount() {
  const text = useWords(words)
  const { number } = useLanguage()
  const users = useApi<unknown[]>('/users').data
  return users && text.peopleCount(users.length, number(users.length))
}

interface Screen {
  to: string
  title: string
  icon: Icon
  after?: ReactNode
}

function Screens({ items }: { items: Screen[] }) {
  if (!items.length) return null
  return (
    <ul className="divide-y divide-line">
      {items.map(({ to, title, icon, after }) => (
        <li key={to}>
          <NavLink
            to={to}
            replace
            className="flex min-h-[50px] items-center gap-3 rounded-control text-base font-semibold text-text no-underline aria-[current=page]:text-link"
          >
            <Glyph icon={icon} size={20} className="text-link" />
            <span className="grow">
              <bdi>{title}</bdi>
            </span>
            <span className="text-small font-normal text-text-muted">{after}</span>
            <Glyph mirror icon={CaretRightIcon} size={15} className="text-text-muted" />
          </NavLink>
        </li>
      ))}
    </ul>
  )
}
