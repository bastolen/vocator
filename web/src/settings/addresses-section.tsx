import {
  DotsThreeIcon,
  NetworkIcon,
  PencilSimpleIcon,
  PlusIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { useEffect, useState } from 'react';

import { api, ApiError, useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  Checkbox,
  Code,
  Content,
  DeleteDialog,
  Dialog,
  Empty,
  Field,
  IconButton,
  IconTile,
  List,
  ListItem,
  Menu,
  Notice,
  Radios,
  Section,
  SettingRow,
  SettingRows,
  toast,
  useWords,
} from '@vocator/ui-kit';

import { useCommand } from '../terminal.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';

interface Allowed {
  address: string;
  name: string;
  /** Lets in about everyone. */
  wide: boolean;
}

interface Addresses {
  version: number;
  on: boolean;
  /** The name of a header, or `connection`. */
  source: string;
  allowed: Allowed[];
  /** The address of this browser, as Vocator sees it now. */
  address: string;
  /** Whether that is on the list. */
  listed: boolean;
  /** What connects to Vocator, such as the web server in front of it. */
  connection: string;
  /** Which of them come from .env. */
  inEnv: { on: boolean; source: boolean; allowed: boolean };
}

type Change = Partial<Pick<Addresses, 'on' | 'source'>> & {
  allowed?: Pick<Allowed, 'address' | 'name'>[];
};

/** Sends a change, with the reason for when the password is asked. */
type Save = (change: Change, reason: string, action: string) => Promise<void>;

/** What a dialog on this screen is about. */
type Task =
  | { kind: 'on' | 'source' }
  | { kind: 'edit'; entry?: Allowed; address?: string }
  | { kind: 'remove'; entry: Allowed };

/** From which addresses people can open Vocator. */
export function AddressesSection() {
  const text = useWords(words);
  const addresses = useApi<Addresses>('/addresses');
  return (
    <Section title={text.addresses} intro={text.addressesIntro}>
      <Content {...addresses}>
        {(data) => <Settings data={data} reload={addresses.reload} />}
      </Content>
    </Section>
  );
}

/** Whether the list is on, where addresses come from, the list, and what to do when nobody can get in. */
function Settings({ data, reload }: { data: Addresses; reload: () => void }) {
  const text = useWords(words);
  const whole = useCommand();
  const [task, setTask] = useState<Task>();
  const { version, on, source, allowed, address, listed, inEnv } = data;
  const wide = allowed.filter((entry) => entry.wide);

  const save: Save = async (change, reason, action) => {
    const json = { version, on, source, allowed, ...change };
    try {
      await api('/addresses', { method: 'PUT', json, reason: { text: reason, action } });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'changed-meanwhile') {
        reload();
      }
      throw error;
    }
    setTask(undefined);
    reload();
    toast({ title: text.saved });
  };

  const close = () => setTask(undefined);
  return (
    <div className="flex max-w-[860px] flex-col gap-9">
      <SettingRows>
        <SettingRow
          name={text.onlyListed}
          note={text.onlyListedNote}
          value={on ? text.isOn : text.isOff}
          env={inEnv.on ? 'IP_LIST' : undefined}
          onEdit={() => setTask({ kind: 'on' })}
        />
        <SettingRow
          name={text.sourceLabel}
          note={text.sourceNote}
          value={sourceName(source, text)}
          env={inEnv.source ? 'IP_ADDRESS_HEADER' : undefined}
          onEdit={() => setTask({ kind: 'source' })}
        />
      </SettingRows>
      <Notice
        title={text.yourAddress(isolate(address))}
        action={
          !listed &&
          !inEnv.allowed && (
            <Button kind="second" onClick={() => setTask({ kind: 'edit', address })}>
              {text.addYours}
            </Button>
          )
        }
      >
        {listed ? text.addressListed : text.addressNotListed}
      </Notice>
      {wide.length > 0 && (
        <Notice tone="wait" title={text.wideTitle}>
          {text.wideText(wide.map((entry) => isolate(entry.address)).join(', '))}
        </Notice>
      )}

      <AllowedList data={data} onTask={setTask} />

      <Section title={text.nobodyGetsIn} intro={text.nobodyGetsInText}>
        <Code>{whole('ip-list:disable')}</Code>
      </Section>

      {task?.kind === 'on' && <OnDialog on={on} save={save} onClose={close} />}
      {task?.kind === 'source' && <SourceDialog data={data} save={save} onClose={close} />}
      {task?.kind === 'edit' && (
        <EditDialog {...task} allowed={allowed} save={save} onClose={close} />
      )}
      {task?.kind === 'remove' && (
        <RemoveDialog {...task} allowed={allowed} save={save} onClose={close} />
      )}
    </div>
  );
}

function AllowedList({ data, onTask }: { data: Addresses; onTask: (task: Task) => void }) {
  const text = useWords(words);
  const { allowed, inEnv } = data;
  return (
    <Section
      title={text.allowedAddresses}
      intro={inEnv.allowed ? text.fromEnv('IP_LIST_ADDRESSES') : text.allowedAddressesText}
      actions={
        !inEnv.allowed && (
          <Button kind="second" icon={PlusIcon} onClick={() => onTask({ kind: 'edit' })}>
            {text.addAddress}
          </Button>
        )
      }
    >
      {allowed.length ? (
        <List>
          {allowed.map((entry) => (
            <ListItem
              key={entry.address}
              before={<IconTile icon={NetworkIcon} />}
              title={entry.name || <Address>{entry.address}</Address>}
              detail={entry.name && <Address>{entry.address}</Address>}
              after={
                !inEnv.allowed && (
                  <Menu
                    align="end"
                    items={[
                      {
                        label: text.change,
                        icon: PencilSimpleIcon,
                        onSelect: () => onTask({ kind: 'edit', entry }),
                      },
                      {
                        label: text.remove,
                        icon: TrashIcon,
                        danger: true,
                        onSelect: () => onTask({ kind: 'remove', entry }),
                      },
                    ]}
                    trigger={(open) => (
                      <IconButton
                        {...open}
                        icon={DotsThreeIcon}
                        label={text.moreFor(nameOf(entry))}
                      />
                    )}
                  />
                )
              }
            />
          ))}
        </List>
      ) : (
        <Empty icon={NetworkIcon} title={text.noAddresses}>
          {text.noAddressesText}
        </Empty>
      )}
    </Section>
  );
}

/** Keeps an address in one piece in a sentence, also from right to left. As `<bdi>` does. */
const isolate = (address: string) => `\u2066${address}\u2069`;

function Address({ children }: { children: string }) {
  return (
    <bdi dir="ltr" className="break-all">
      {children}
    </bdi>
  );
}

const nameOf = ({ name, address }: Allowed) => name || address;

const without = (allowed: Allowed[], entry?: Allowed) =>
  allowed.filter(({ address }) => address !== entry?.address);

/** For a new address, and to change one. */
function EditDialog({
  entry,
  address: suggested = '',
  allowed,
  save,
  onClose,
}: {
  entry?: Allowed;
  address?: string;
  allowed: Allowed[];
  save: Save;
  onClose: () => void;
}) {
  const text = useWords(words);
  const [address, setAddress] = useState(entry?.address ?? suggested);
  const [name, setName] = useState(entry?.name ?? '');
  const { busy, run, problem } = useTask();
  const title = entry ? text.changeAddress : text.addAddress;
  const next = { address, name };

  const submit = () =>
    run(() =>
      save(
        {
          // In its old place.
          allowed: entry
            ? allowed.map((one) => (one.address === entry.address ? next : one))
            : [...allowed, next],
        },
        text.reasonAddresses,
        entry ? text.save : text.addAddress,
      ),
    );

  return (
    <Dialog
      large
      open
      onClose={onClose}
      onSubmit={submit}
      title={title}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button busy={busy}>{entry ? text.save : text.addAddress}</Button>
        </>
      }
    >
      <Field
        label={text.addressOrRange}
        hint={address.includes(':') ? text.addressHintLong : text.addressHint}
        dir="ltr"
        height={44}
        autoFocus
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        maxLength={100}
        required
        value={address}
        error={problem}
        onChange={(event) => setAddress(event.target.value)}
      />
      <Field
        label={text.addressName}
        hint={text.addressNameHint}
        height={44}
        autoComplete="off"
        maxLength={100}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
    </Dialog>
  );
}

function RemoveDialog({
  entry,
  allowed,
  save,
  onClose,
}: {
  entry: Allowed;
  allowed: Allowed[];
  save: Save;
  onClose: () => void;
}) {
  const text = useWords(words);
  const { busy, run, problem } = useTask();
  return (
    <DeleteDialog
      open
      busy={busy}
      onClose={onClose}
      onDelete={() =>
        run(() => save({ allowed: without(allowed, entry) }, text.reasonAddresses, text.remove))
      }
      title={text.removeQuestion(isolate(nameOf(entry)))}
      deleteLabel={text.remove}
    >
      {problem ?? text.removeAddressText}
    </DeleteDialog>
  );
}

const usual = ['connection', 'x-forwarded-for', 'cf-connecting-ip'] as const;
type Choice = (typeof usual)[number] | 'other';

const sourceName = (source: string, text: typeof words.en) =>
  ({
    connection: text.sources.connection,
    'x-forwarded-for': 'X-Forwarded-For',
    'cf-connecting-ip': text.sources.cloudflare,
  })[source] ?? <bdi dir="ltr">{source}</bdi>;

function OnDialog({ on, save, onClose }: { on: boolean; save: Save; onClose: () => void }) {
  const text = useWords(words);
  const [next, setNext] = useState(on);
  const { busy, run, problem } = useTask();
  const submit = () =>
    run(() =>
      save(
        { on: next },
        next ? text.reasonAddressesOn : text.reasonAddressesOff,
        next ? text.switchOn : text.switchOff,
      ),
    );
  return (
    <Dialog
      large
      open
      title={text.addresses}
      onClose={onClose}
      onSubmit={() => (next === on ? onClose() : void submit())}
      actions={<Actions busy={busy} onClose={onClose} />}
    >
      {problem && <Notice tone="bad" title={problem} />}
      <Checkbox
        label={text.onlyListed}
        hint={text.onlyListedText}
        checked={next}
        onChange={({ target }) => setNext(target.checked)}
      />
    </Dialog>
  );
}

function Actions({ busy, onClose }: { busy: boolean; onClose: () => void }) {
  const text = useWords(words);
  return (
    <>
      <Button type="button" kind="second" onClick={onClose}>
        {text.cancel}
      </Button>
      <Button busy={busy}>{text.save}</Button>
    </>
  );
}

/** Where Vocator reads the address of a visitor. */
function SourceDialog({
  data,
  save,
  onClose,
}: {
  data: Addresses;
  save: Save;
  onClose: () => void;
}) {
  const text = useWords(words);
  const { source, connection } = data;
  const saved: Choice = usual.find((one) => one === source) ?? 'other';
  const [choice, setChoice] = useState(saved);
  const [typed, setTyped] = useState(saved === 'other' ? source : '');
  const { busy, run, problem } = useTask();
  const forwarded = useSeen('x-forwarded-for', connection);
  const cloudflare = useSeen('cf-connecting-ip', connection);
  const other = useSeen(typed, connection);

  const submit = () =>
    run(() => save({ source: choice === 'other' ? typed : choice }, text.reasonSource, text.save));

  return (
    <Dialog
      large
      open
      title={text.source}
      intro={text.sourceText}
      onClose={onClose}
      onSubmit={() => void submit()}
      actions={<Actions busy={busy} onClose={onClose} />}
    >
      {problem && <Notice tone="bad" title={problem} />}
      <Radios
        label={text.sourceLabel}
        value={choice}
        onChange={setChoice}
        options={[
          {
            value: 'connection',
            label: text.sources.connection,
            detail: `${text.sourceDetails.connection} ${text.seesNow(isolate(connection))}`,
          },
          {
            value: 'x-forwarded-for',
            label: 'X-Forwarded-For',
            detail: `${text.sourceDetails.forwarded} ${forwarded}`,
          },
          {
            value: 'cf-connecting-ip',
            label: text.sources.cloudflare,
            detail: `${text.sourceDetails.cloudflare} ${cloudflare}`,
          },
          { value: 'other', label: text.sources.other, detail: text.sourceDetails.other },
        ]}
      />
      {choice === 'other' && (
        <Field
          label={text.headerName}
          hint={other || text.headerHint}
          dir="ltr"
          height={44}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          pattern="[A-Za-z0-9\-]+"
          maxLength={100}
          required
          value={typed}
          onChange={(event) => setTyped(event.target.value.trim())}
        />
      )}
      <Notice tone="wait" title={text.safeHeader}>
        {text.safeHeaderText}
      </Notice>
    </Dialog>
  );
}

/** Says which address a header gives for this request, a moment after someone typed its name. */
function useSeen(header: string, connection: string) {
  const text = useWords(words);
  const [seen, setSeen] = useState<{ header: string; address: string | null }>();
  useEffect(() => {
    if (!/^[a-z0-9-]+$/i.test(header)) {
      return;
    }
    let current = true;
    async function look() {
      const answer = await api<{ address: string | null }>(`/addresses/seen/${header}`).catch(
        () => undefined,
      );
      if (current && answer) {
        setSeen({ header, ...answer });
      }
    }
    const timer = setTimeout(() => void look(), 300);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [header]);
  if (seen?.header !== header) {
    return '';
  }
  return seen.address ? text.seesNow(isolate(seen.address)) : text.notSent(isolate(connection));
}
