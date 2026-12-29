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
  Code,
  Content,
  DeleteDialog,
  Dialog,
  Empty,
  Field,
  Form,
  IconButton,
  IconTile,
  List,
  ListItem,
  Menu,
  Notice,
  Radios,
  Section,
  Switch,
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
}

type Change = Partial<Pick<Addresses, 'on' | 'source'>> & {
  allowed?: Pick<Allowed, 'address' | 'name'>[];
};

/** Sends a change, with the reason for when the password is asked. */
type Save = (change: Change, reason: string, action: string) => Promise<void>;

/** What a dialog on this screen is about. */
type Task =
  { kind: 'edit'; entry?: Allowed; address?: string } | { kind: 'remove'; entry: Allowed };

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

function Settings({ data, reload }: { data: Addresses; reload: () => void }) {
  const text = useWords(words);
  const whole = useCommand();
  const [task, setTask] = useState<Task>();
  const { run, problem, clear } = useTask();
  const { version, on, source, allowed, address, listed } = data;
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
    clear();
    reload();
    toast({ title: text.saved });
  };

  const turn = (on: boolean) =>
    run(() =>
      save(
        { on },
        on ? text.reasonAddressesOn : text.reasonAddressesOff,
        on ? text.switchOn : text.switchOff,
      ),
    );

  return (
    <div className="flex max-w-[680px] flex-col gap-8 [&>*+*]:border-t [&>*+*]:border-line [&>*+*]:pt-7">
      <div className="flex flex-col gap-4">
        <Switch label={text.onlyListed} hint={text.onlyListedText} on={on} onChange={turn} />
        {problem && <Notice tone="bad" title={problem} />}
        {wide.length > 0 && (
          <Notice tone="wait" title={text.wideTitle}>
            {text.wideText(wide.map((entry) => isolate(entry.address)).join(', '))}
          </Notice>
        )}
        <Notice
          title={text.yourAddress(isolate(address))}
          action={
            !listed && (
              <Button kind="second" onClick={() => setTask({ kind: 'edit', address })}>
                {text.addYours}
              </Button>
            )
          }
        >
          {listed ? text.addressListed : text.addressNotListed}
        </Notice>
      </div>

      <Section
        title={text.allowedAddresses}
        intro={text.allowedAddressesText}
        actions={
          <Button kind="second" icon={PlusIcon} onClick={() => setTask({ kind: 'edit' })}>
            {text.addAddress}
          </Button>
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
                  <Menu
                    align="end"
                    items={[
                      {
                        label: text.change,
                        icon: PencilSimpleIcon,
                        onSelect: () => setTask({ kind: 'edit', entry }),
                      },
                      {
                        label: text.remove,
                        icon: TrashIcon,
                        danger: true,
                        onSelect: () => setTask({ kind: 'remove', entry }),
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

      <SourceForm data={data} save={save} />

      <Section title={text.nobodyGetsIn} intro={text.nobodyGetsInText}>
        <Code>{whole('ip-list:disable')}</Code>
      </Section>

      {task?.kind === 'edit' && (
        <EditDialog {...task} allowed={allowed} save={save} onClose={() => setTask(undefined)} />
      )}
      {task?.kind === 'remove' && (
        <RemoveDialog {...task} allowed={allowed} save={save} onClose={() => setTask(undefined)} />
      )}
    </div>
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

/** Where Vocator reads the address of a visitor. */
function SourceForm({ data, save }: { data: Addresses; save: Save }) {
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
    run(() =>
      save({ source: choice === 'other' ? typed : choice }, text.reasonSource, text.saveSource),
    );

  return (
    <Section title={text.source} intro={text.sourceText}>
      <Form
        className="max-w-none"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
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
        <Button kind="second" busy={busy}>
          {text.saveSource}
        </Button>
      </Form>
    </Section>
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
