import { useParams, useSearchParams } from 'react-router';

import { useApi } from '@vocator/plugin-kit/screen';
import { Columns, Content, Page, SelectField, Stack, useWords } from '@vocator/ui-kit';

import { dataFields } from '../../../server/src/email-content.ts';
import { useWhen } from '../when.ts';
import type { Email } from './draft.ts';
import { Frame, Inbox, useVersions } from './preview.tsx';
import { emailWords } from './words.ts';

/** Two versions next to each other. On a phone they are under each other. */
export function ComparePage() {
  const text = useWords(emailWords);
  const { id } = useParams();
  const answer = useApi<Email>(`/emails/${id}`);
  return (
    <Page
      title={text.compareTitle}
      intro={answer.data && <bdi>{answer.data.name}</bdi>}
      back={`/emails/${id}?tab=versions`}
    >
      <Content {...answer}>{(email) => <Compare email={email} />}</Content>
    </Page>
  );
}

function Compare({ email }: { email: Email }) {
  const text = useWords(emailWords);
  const [search, setSearch] = useSearchParams();
  const { versions, revision, publishedRevision } = email;
  // At first, what changed last: the draft against the newest version, or the newest two.
  const changed = revision !== publishedRevision;
  const first = {
    one: (changed ? versions[0] : versions[1])?.id ?? 'draft',
    other: changed ? 'draft' : (versions[0]?.id ?? 'draft'),
  };
  const side = (key: 'one' | 'other') => (
    <Side
      key={key}
      label={text[key]}
      email={email}
      which={search.get(key) ?? first[key]}
      onWhich={(which) => {
        const now = { ...first, ...Object.fromEntries(search), [key]: which };
        setSearch(now, { replace: true });
      }}
    />
  );
  return (
    <Columns min={320}>
      {side('one')}
      {side('other')}
    </Columns>
  );
}

function Side({
  label,
  email,
  which,
  onWhich,
}: {
  label: string;
  email: Email;
  which: string;
  onWhich: (which: string) => void;
}) {
  const text = useWords(emailWords);
  const when = useWhen();
  const options = useVersions(email);
  const version = email.versions.find(({ id }) => id === which);
  const made = version
    ? { at: version.createdAt, by: version.maker }
    : { at: email.changedAt, by: email.changedBy ?? text.someone };
  return (
    <Stack className="gap-3!">
      <SelectField label={label} options={options} value={which} onChange={onWhich} />
      <div>
        <p className="text-small text-text-muted">
          {text.by(when.moment(made.at), `\u2068${made.by}\u2069`)}
        </p>
        <Inbox
          {...(version ?? email.draft)}
          person={{ ...email.people.sample, ...dataFields(email.draft) }}
        />
      </div>
      <Frame email={email} which={which} revision={email.revision} person="sample" width="phone" />
    </Stack>
  );
}
