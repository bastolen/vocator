import { ColumnsIcon, PlusIcon, UsersIcon } from '@phosphor-icons/react'
import { api, useUser, type Contact } from '@vocator/plugin-kit/screen'
import {
  Avatar,
  Button,
  Content,
  Empty,
  IconButton,
  List,
  ListItem,
  Menu,
  Page,
  Pages,
  Row,
  SearchField,
  Stack,
  Switch,
  Table,
  TextLink,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useEffect, useState } from 'react'
import { ErrorBoundary } from '../error-boundary.tsx'
import { readNames, readPage, useListAddress, writeNames } from '../list-address.ts'
import { useOpenOver } from '../over.ts'
import { usePhone } from '../use-phone.ts'
import { useQuickTask } from '../use-task.ts'
import { useWhen } from '../when.ts'
import { words } from '../words.ts'
import type { ContactField } from '../fields/use-fields.ts'
import { useColumns, useColumnValues, type ContactColumn } from './columns.tsx'
import {
  forPlugins,
  hasName,
  useAboutContacts,
  useNameOf,
  useSearch,
  type Search,
} from './use-contacts.ts'
import { contactWords } from './words.ts'

/** The order in the address. Without one, who did something last is first. */
const orders: Record<string, Pick<Search, 'sort' | 'down'>> = {
  'activity-asc': { sort: 'activity', down: false },
  added: { sort: 'added', down: true },
  'added-asc': { sort: 'added', down: false },
  name: { sort: 'name', down: false },
  'name-desc': { sort: 'name', down: true },
}
const usual: Pick<Search, 'sort' | 'down'> = { sort: 'activity', down: true }
const nameOfOrder = ({ sort, down }: Pick<Search, 'sort' | 'down'>) =>
  Object.keys(orders).find((name) => orders[name]!.sort === sort && orders[name]!.down === down)

export function ContactsPage() {
  const text = useWords(contactWords)
  const own = useWords(words)
  const { number } = useLanguage()
  const phone = usePhone()
  const openOver = useOpenOver()
  const mayEdit = useUser().may('contacts.edit')
  const { values, words: query, typed, type, change } = useListAddress()
  const order = values.get('sort') ?? ''
  const search: Search = {
    ...(Object.hasOwn(orders, order) ? orders[order]! : usual),
    ...{ query, page: readPage(values), anonymous: values.get('anonymous') === 'yes' },
  }
  const about = useAboutContacts()
  const found = useSearch(search)
  const total = found.data?.total
  const columns = useColumns(
    about.data?.fields.filter(({ sensitive }) => !sensitive || about.data!.maySeeSensitive),
  )
  // Of the address, then what this person chose, and else what everyone starts with.
  const [justChosen, setJustChosen] = useState<string[]>()
  const atFirst = columns.filter((column) => column.atFirst).map(({ id }) => id)
  const shown = readNames(values, 'columns') ?? justChosen ?? about.data?.columns ?? atFirst
  const quickly = useQuickTask()
  function toggle(id: string) {
    const next = shown.includes(id) ? shown.filter((other) => other !== id) : [...shown, id]
    setJustChosen(next)
    // Only a change here goes in the address, never what was saved before. It is no step to go back
    // to, because it is also saved.
    const known = columns.map(({ id }) => id).filter((id) => next.includes(id))
    change({ columns: writeNames(known, atFirst) }, { replace: true })
    void quickly(() => api('/contacts/columns', { method: 'PUT', json: { columns: next } }))
  }

  // A page that is not there any more, such as in an old link.
  const lastPage = found.data && Math.max(1, Math.ceil(found.data.total / found.data.pageSize))
  useEffect(() => {
    if (found.current && lastPage && search.page > lastPage) {
      change({ page: lastPage > 1 ? String(lastPage) : undefined }, { replace: true })
    }
  }, [found.current, lastPage, search.page])

  const add = () => openOver('/contacts/new')
  const nothingYet = total === 0 && !search.query.trim() && !search.anonymous
  return (
    <Page
      title={own.contacts}
      count={
        total === undefined || nothingYet ? undefined : text.count(total, number(total))
      }
      actions={
        mayEdit &&
        !nothingYet &&
        (phone ? (
          <IconButton
            label={text.newContact}
            icon={PlusIcon}
            onClick={add}
            className="bg-action! text-on-action"
          />
        ) : (
          <Button icon={PlusIcon} onClick={add}>
            {text.newContact}
          </Button>
        ))
      }
    >
      {(!nothingYet || about.data?.hasAnonymous) && (
        <Row className="gap-x-5 gap-y-2.5">
          <SearchField
            label={text.search}
            autoComplete="off"
            className="max-sm:w-full"
            value={typed}
            maxLength={200}
            onChange={(event) => type(event.target.value)}
          />
          {(about.data?.hasAnonymous || search.anonymous) && (
            <div className="max-sm:w-full">
              <Switch
                label={text.showAnonymous}
                on={search.anonymous}
                onChange={(on) => change({ anonymous: on ? 'yes' : undefined, page: undefined })}
              />
            </div>
          )}
          <span role="status" className="ms-auto">
            {/* Everyone else sees the number next to the title change. */}
            <span className="sr-only">
              {search.query.trim() &&
                found.current &&
                found.data &&
                text.found(found.data.total, number(found.data.total))}
            </span>
          </span>
          {!phone && (
            <Menu
              align="end"
              items={columns.map(({ id, title, part }) => ({
                label: part ? own.fromPlugin(title, part.pluginName) : title,
                checked: shown.includes(id),
                several: true,
                onSelect: () => toggle(id),
              }))}
              trigger={(open) => (
                <Button {...open} kind="second" icon={ColumnsIcon}>
                  {text.columns}
                </Button>
              )}
            />
          )}
        </Row>
      )}
      <Content state={found.state} data={found.data} onRetry={found.onRetry}>
        {({ contacts, total, pageSize }) =>
          total === 0 ? (
            nothingYet ? (
              <Empty
                icon={UsersIcon}
                title={text.none}
                action={
                  mayEdit && (
                    <Button icon={PlusIcon} onClick={add}>
                      {text.newContact}
                    </Button>
                  )
                }
              >
                {text.noneText}
              </Empty>
            ) : (
              <Empty
                icon={UsersIcon}
                title={text.noneFound}
                action={
                  search.query && (
                    <Button kind="second" onClick={() => type('')}>
                      {text.clearSearch}
                    </Button>
                  )
                }
              >
                {search.query && text.noneFoundText}
              </Empty>
            )
          ) : (
            <Stack>
              {phone ? (
                <PhoneList contacts={contacts} />
              ) : (
                <ContactTable
                  contacts={contacts}
                  fields={about.data?.fields}
                  columns={columns.filter(({ id }) => shown.includes(id))}
                  search={search}
                  onSort={(order) => change({ sort: nameOfOrder(order), page: undefined })}
                />
              )}
              {total > pageSize && (
                <Pages
                  page={search.page}
                  pageSize={pageSize}
                  total={total}
                  onPage={(page) => change({ page: page > 1 ? String(page) : undefined })}
                />
              )}
            </Stack>
          )
        }
      </Content>
    </Page>
  )
}

/** What stands under the name. Without a name, the email address is there already. */
const detailOf = (contact: Contact) => (hasName(contact) ? contact.email : null)

function ContactTable({
  contacts,
  fields,
  columns,
  search,
  onSort,
}: {
  contacts: Contact[]
  fields?: ContactField[]
  columns: ContactColumn[]
  search: Search
  onSort: (change: Pick<Search, 'sort' | 'down'>) => void
}) {
  const own = useWords(words)
  const nameOf = useNameOf()
  const values = useColumnValues(columns, contacts)
  return (
    <Table
      roomy
      label={own.contacts}
      rows={contacts}
      rowId={({ id }) => id}
      rowLabel={nameOf}
      sort={{ id: search.sort, down: search.down }}
      // The newest first, and names from A to Z.
      onSort={({ id, down }) =>
        onSort({ sort: id as Search['sort'], down: id === search.sort ? down : id !== 'name' })
      }
      columns={[
        {
          id: 'name',
          title: own.name,
          sortable: true,
          width: '28%',
          cell: (contact) => (
            <span className="flex min-w-52 items-center gap-3">
              <Avatar name={nameOf(contact)} size={40} />
              <span className="min-w-0">
                <TextLink
                  alone
                  to={`/contacts/${contact.id}`}
                  className="text-[15px] text-text wrap-anywhere"
                >
                  <bdi>{nameOf(contact)}</bdi>
                </TextLink>
                {/* It is in a column of its own already. */}
                {!columns.some(({ id }) => id === 'email') && (
                  <span className="block text-small text-text-muted wrap-anywhere">
                    <bdi>{detailOf(contact)}</bdi>
                  </span>
                )}
              </span>
            </span>
          ),
        },
        ...columns.map(({ id, title, Cell, load, part }) => ({
          ...{ id, title, sortable: id === 'activity' || id === 'added' },
          cell: (contact: Contact) => {
            const known = values[id]
            const problem = <span className="text-text-muted">{own.partFailed}</span>
            if (part?.failed || known === 'failed') return problem
            if (!Cell || (load && !known)) return null
            return (
              <ErrorBoundary instead={problem} retryOn={contact}>
                <Cell
                  contact={part ? forPlugins(contact, fields) : contact}
                  value={known?.[contact.id]}
                />
              </ErrorBoundary>
            )
          },
        })),
      ]}
    />
  )
}

function PhoneList({ contacts }: { contacts: Contact[] }) {
  const nameOf = useNameOf()
  const when = useWhen()
  return (
    <List>
      {contacts.map((contact) => (
        <ListItem
          key={contact.id}
          to={`/contacts/${contact.id}`}
          before={<Avatar name={nameOf(contact)} size={46} />}
          title={nameOf(contact)}
          detail={detailOf(contact) ?? contact.phone}
          after={contact.activeAt && when.moment(contact.activeAt, true)}
        />
      ))}
    </List>
  )
}
