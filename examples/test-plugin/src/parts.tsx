import { NotePencilIcon, TimerIcon } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';

import {
  api,
  useApi,
  useUser,
  type ContactPartProps,
  type OpenEmail,
  type Parts,
  type PlacedForm,
} from '@vocator/plugin-kit/screen';
import {
  Button,
  ChoiceField,
  Code,
  Content,
  Dialog,
  Field,
  Form,
  List,
  ListItem,
  Stack,
  useWords,
} from '@vocator/ui-kit';

import { AdminSettings, SpamSettings } from './settings.tsx';
import { words } from './words.ts';

const base = '/plugins/test-plugin';
const load = (ids: string[]) => api<Record<string, number>>(`${base}/points`, { json: { ids } });

function PointsCard({ contact, reload }: ContactPartProps) {
  const text = useWords(words);
  const user = useUser();
  const [count, setCount] = useState<number>();
  useEffect(() => {
    void load([contact.id]).then((points) => setCount(points[contact.id] ?? 0));
  }, [contact]);

  async function give() {
    await api(`${base}/contacts/${contact.id}/points`, { method: 'POST' });
    reload();
  }

  return (
    <Stack>
      <p role="status">{count !== undefined && text.points(count)}</p>
      {user.may('test-plugin.edit') && (
        <Button kind="second" onClick={give} className="self-start">
          {text.give}
        </Button>
      )}
    </Stack>
  );
}

const ways = ['unsubscribed', 'subscribed', 'blocked', 'unblocked'] as const;

function TryTab({ contact, reload }: ContactPartProps) {
  const text = useWords(words);
  const [said, setSaid] = useState('');
  const path = `${base}/contacts/${contact.id}`;

  async function change(way: (typeof ways)[number]) {
    const { changed } = await api<{ changed: boolean }>(`${path}/contactable`, { json: { way } });
    setSaid(changed ? text.changed : text.same);
    reload();
  }
  async function makeActive() {
    await api(`${path}/active`, { method: 'POST' });
    setSaid(text.changed);
    reload();
  }
  async function score() {
    await api(`${path}/scores`, { method: 'POST' });
    setSaid(text.changed);
    reload();
  }

  return (
    <Stack>
      <div className="flex flex-wrap gap-2">
        <Button kind="second" onClick={makeActive}>
          {text.active}
        </Button>
        {ways.map((way) => (
          <Button key={way} kind="second" onClick={() => change(way)}>
            {text.ways[way]}
          </Button>
        ))}
      </div>
      <p role="status">{said}</p>
      <Button kind="second" onClick={score} className="self-start">
        {text.scores}
      </Button>
      <Visits path={path} reload={reload} />
      {useUser().may('emails.view') && <SendEmail path={path} reload={reload} />}
    </Stack>
  );
}

/** Adds a visit, and connects the number of a browser to this contact. */
function Visits({ path, reload }: { path: string; reload(): void }) {
  const text = useWords(words);
  const [visitor, setVisitor] = useState('');
  const [said, setSaid] = useState('');
  async function run(what: 'visit' | 'browser', json: object) {
    const { isDone } = await api<{ isDone: boolean }>(`${path}/${what}`, { json });
    setSaid(isDone ? text.changed : text.noTracking);
    reload();
  }
  return (
    <Stack>
      <Button kind="second" onClick={() => run('visit', {})} className="self-start">
        {text.visit}
      </Button>
      <Form action={() => run('browser', { visitor })}>
        <Field
          label={text.browser}
          hint={text.browserHint}
          value={visitor}
          maxLength={100}
          onChange={({ target }) => setVisitor(target.value)}
          required
        />
        <Button kind="second">{text.connect}</Button>
      </Form>
      <p role="status">{said}</p>
    </Stack>
  );
}

function SendEmail({ path, reload }: { path: string; reload(): void }) {
  const text = useWords(words);
  const emails = useApi<{ id: string; name: string; version: number | null }[]>('/emails');
  const [emailId, setEmailId] = useState('');
  const [status, setStatus] = useState('');
  async function send() {
    const answer = await api<{ status: string }>(`${path}/emails`, { json: { emailId } });
    setStatus(text.status(answer.status));
    reload();
  }
  return (
    <Content {...emails} empty={<p>{text.noEmail}</p>}>
      {(emails) => (
        <Stack>
          <ChoiceField
            label={text.which}
            value={emailId}
            onChange={setEmailId}
            options={emails
              .filter(({ version }) => version)
              .map(({ id, name }) => ({ value: id, label: name }))}
          />
          <Button onClick={send} disabled={!emailId} className="self-start">
            {text.send}
          </Button>
          <p role="status">{status}</p>
        </Stack>
      )}
    </Content>
  );
}

function NoteDialog({ contact, reload, onClose }: ContactPartProps & { onClose(): void }) {
  const text = useWords(words);
  const [note, setNote] = useState('');
  async function add() {
    await api(`${base}/contacts/${contact.id}/notes`, { json: { text: note } });
    reload();
    onClose();
  }
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={add}
      title={text.note}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button>{text.add}</Button>
        </>
      }
    >
      <Field
        label={text.note}
        value={note}
        maxLength={500}
        onChange={({ target }) => setNote(target.value)}
        required
      />
    </Dialog>
  );
}

/** Opens from the menu of the planned line, which gives the number of points as `item`. */
function EndDialog({
  contact,
  item,
  reload,
  onClose,
}: ContactPartProps & { item?: string; onClose(): void }) {
  const text = useWords(words);
  async function end() {
    await api(`${base}/contacts/${contact.id}/points`, { method: 'DELETE' });
    reload();
    onClose();
  }
  return (
    <Dialog
      open
      onClose={onClose}
      onSubmit={end}
      tone="bad"
      title={text.endTitle}
      intro={text.points(Number(item))}
      actions={
        <>
          <Button type="button" kind="second" onClick={onClose}>
            {text.cancel}
          </Button>
          <Button kind="danger">{text.end}</Button>
        </>
      }
    />
  );
}

function TopPart({ data }: { data: { id: string; email: string | null; points: number }[] }) {
  const text = useWords(words);
  if (!data.length) {
    return <p>{text.nobody}</p>;
  }
  return (
    <List>
      {data.map(({ id, email, points }) => (
        <ListItem key={id} title={email ?? id} after={text.points(points)} to={`/contacts/${id}`} />
      ))}
    </List>
  );
}

function UsedPart({ data }: { data: { hook: string; times: number }[] }) {
  const text = useWords(words);
  if (!data.length) {
    return <p>{text.noLog}</p>;
  }
  return (
    <List>
      {data.map(({ hook, times }) => (
        <ListItem key={hook} title={hook} after={times} />
      ))}
    </List>
  );
}

function FormLink({ form: { address } }: { form: PlacedForm }) {
  return <Code label={useWords(words).link}>{address}</Code>;
}

/** For Your account and Users. */
function SignedIn() {
  return <p>{useWords(words).youAre(useUser().name)}</p>;
}

function EmailPart({ email: { id, name } }: { email: OpenEmail }) {
  return (
    <div>
      {useWords(words).thisEmail(name)} <Code>{id}</Code>
    </div>
  );
}

/** One for every place, by their key in the package.json. */
export const parts: Parts = {
  points: { Part: PointsCard },
  try: { Part: TryTab },
  note: { icon: NotePencilIcon, Dialog: NoteDialog },
  end: { icon: TimerIcon, danger: true, Dialog: EndDialog },
  column: { load, Cell: ({ value }) => value ?? 0 },
  top: { Part: TopPart },
  used: { Part: UsedPart },
  link: { Part: FormLink },
  account: { Part: SignedIn },
  users: { Part: SignedIn },
  email: { Part: EmailPart },
  spam: { Part: SpamSettings },
  admins: { Part: AdminSettings },
};
