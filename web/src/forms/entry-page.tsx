import { ArrowClockwiseIcon, TrashIcon } from '@phosphor-icons/react';
import { useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  DeleteDialog,
  Details,
  IconTile,
  Notice,
  Page,
  Section,
  Stack,
  Status,
  TextLink,
  toast,
  useLanguage,
  useWords,
  type Tone,
} from '@vocator/ui-kit';

import type { ActionStatus } from '../../../server/src/form-actions.ts';
import type { FormAction } from '../../../server/src/form-content.ts';
import type { ShownAnswer as Answer } from '../../../server/src/form-entries.ts';
import { contactWords } from '../contacts/words.ts';
import { lastAddress } from '../list-address.ts';
import { useSpamChecks } from '../plugin-parts.tsx';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { actionWords } from './action-words.ts';
import { entryWords } from './entry-words.ts';
import { useDescribeAction } from './form-actions.tsx';
import { NotSpamDialog } from './not-spam-dialog.tsx';
import { ShownAnswer, useTitleOf } from './shown-answer.tsx';

interface RanAction {
  id: string;
  action: FormAction;
  status: ActionStatus;
  problem: string | null;
  /** The name of its segment or colleague. */
  about: string | null;
}

interface Entry {
  id: string;
  createdAt: string;
  form: { id: string; name: string };
  answers: Answer[];
  /** What the form does after sending, in order. */
  actions: RanAction[];
  /** Why it looks like spam, or nothing when it does not. */
  spam: string[] | null;
  /** For suspected spam: whether a campaign starts with this form, and has a run of this entry. */
  campaigns?: { starts: boolean; hasRun: boolean };
  problem: string | null;
  address: string | null;
  page: string | null;
  utm: Record<string, string>;
  /** The app that sent it through the API. */
  app: { id: string; name: string } | null;
  hasContact: boolean;
  /** Only for who may open it. */
  contact: { id: string; name: string } | null;
}

/** Everything that someone sent with a form, and where it went. */
export function EntryPage() {
  const text = useWords(entryWords);
  const { id, entry } = useParams();
  const found = useApi<Entry>(`/forms/${id}/entries/${entry}`);
  const { date } = useLanguage();
  const { may } = useUser();
  const navigate = useNavigate();
  const { run, busy, problem } = useTask();
  const own = useWords(actionWords);
  const retrying = useTask();
  const deleting = useTask();
  const [asks, setAsks] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const path = `/forms/${id}/entries/${entry}`;
  const back = lastAddress(`/forms/${id}/entries`);
  const { data } = found;

  const notSpam = (json?: { startsCampaigns: boolean; endsSpam: boolean }) =>
    run(async () => {
      await api(`${path}/not-spam`, json ? { json } : { method: 'POST' });
      setChoosing(false);
      toast({ title: text.notSpamDone });
      found.reload();
    });
  const retry = () =>
    retrying.run(async () => {
      const { good } = await api<{ good: boolean }>(`${path}/retry`, { method: 'POST' });
      toast(good ? { title: own.retried } : { kind: 'failed', title: own.retryFailed });
      found.reload();
    });
  const remove = () =>
    deleting.run(async () => {
      await api(path, { method: 'DELETE' });
      toast({ title: text.deleted });
      void navigate(back);
    });

  return (
    <Page
      title={
        data
          ? text.entry(date(data.createdAt, { dateStyle: 'long', timeStyle: 'short' }))
          : text.entries
      }
      back={back}
      actions={
        data &&
        may('entries.delete') && (
          <Button kind="second" icon={TrashIcon} onClick={() => setAsks(true)}>
            {text.deleteEntry}
          </Button>
        )
      }
    >
      <Content {...found} kind="form">
        {(entry) => (
          <Stack gap="large">
            {entry.spam && (
              <Notice
                tone="wait"
                title={text.suspected}
                action={
                  may('entries.edit') && (
                    <Button
                      kind="second"
                      busy={busy && !choosing}
                      onClick={() =>
                        entry.campaigns?.starts || entry.campaigns?.hasRun
                          ? setChoosing(true)
                          : notSpam()
                      }
                    >
                      {text.notSpam}
                    </Button>
                  )
                }
              >
                <Reasons spam={entry.spam} />
                <p>{text.suspectedText}</p>
                {problem && !choosing && <p className="text-danger">{problem}</p>}
              </Notice>
            )}
            {choosing && entry.campaigns && (
              <NotSpamDialog
                {...{ ...entry.campaigns, busy, problem }}
                onClose={() => setChoosing(false)}
                onSave={notSpam}
              />
            )}
            {entry.problem && (
              <Notice tone="bad" title={text.problem}>
                <Problem code={entry.problem} />
              </Notice>
            )}
            <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[3fr_2fr]">
              <Section title={text.answers}>
                <Answers answers={entry.answers} />
              </Section>
              <Stack gap="large">
                <Section title={text.about}>
                  <About entry={entry} />
                </Section>
                {!entry.spam && (entry.actions.length > 0 || entry.problem) && (
                  <Section title={own.happened}>
                    <Stack>
                      {entry.actions.length > 0 && <Actions actions={entry.actions} />}
                      {isFailed(entry) && (
                        <>
                          {may('entries.edit') && (
                            <Button
                              kind="second"
                              icon={ArrowClockwiseIcon}
                              busy={retrying.busy}
                              onClick={retry}
                              className="self-start"
                            >
                              {own.retry}
                            </Button>
                          )}
                          <Quiet>{own.retryText}</Quiet>
                          {retrying.problem && <p className="text-danger">{retrying.problem}</p>}
                        </>
                      )}
                    </Stack>
                  </Section>
                )}
              </Stack>
            </div>
          </Stack>
        )}
      </Content>
      {asks && (
        <DeleteDialog
          open
          busy={deleting.busy}
          onClose={() => setAsks(false)}
          onDelete={remove}
          title={text.deleteQuestion}
          deleteLabel={text.deleteEntry}
        >
          {deleting.problem ? (
            <span className="text-danger">{deleting.problem}</span>
          ) : (
            text.deleteText
          )}
        </DeleteDialog>
      )}
    </Page>
  );
}

const isFailed = ({ problem, actions }: Entry) =>
  Boolean(problem) || actions.some(({ status }) => status === 'failed');

const tones: Record<ActionStatus, Tone> = {
  ...{ waiting: 'wait', running: 'wait', done: 'good' },
  ...{ failed: 'bad', skipped: 'quiet' },
};

function Actions({ actions }: { actions: RanAction[] }) {
  const text = useWords(actionWords);
  const describe = useDescribeAction(actions.map(({ action }) => action));
  return (
    <ul aria-label={text.happened} className="flex flex-col gap-4">
      {actions.map(({ id, action, status, problem, about }) => {
        const { icon, title, detail } = describe(action, about);
        return (
          <li key={id} className="flex items-start gap-3">
            <IconTile icon={icon} />
            <span className="min-w-0 grow">
              <span className="wrap-anywhere">{title}</span>
              {(problem || detail) && (
                <span className="block text-small text-text-muted">
                  {problem ? (text.problems[problem] ?? text.problems.failed) : detail}
                </span>
              )}
            </span>
            <Status tone={tones[status]}>{text.statuses[status]}</Status>
          </li>
        );
      })}
    </ul>
  );
}

function Reasons({ spam }: { spam: string[] }) {
  const text = useWords(entryWords);
  const checks = useSpamChecks();
  return (
    <ul>
      {spam.map((reason) => (
        // The plugin of a check can be gone.
        <li key={reason}>
          {text.reasons[reason] ?? text.byPlugin(`\u2068${checks.get(reason) ?? reason}\u2069`)}
        </li>
      ))}
    </ul>
  );
}

function Problem({ code }: { code: string }) {
  const { errors } = useWords(words);
  const { problemText } = useWords(entryWords);
  return <p>{errors[code] ?? problemText}</p>;
}

function Answers({ answers }: { answers: Answer[] }) {
  const text = useWords(entryWords);
  const titleOf = useTitleOf();
  if (!answers.length) {
    return <p className="text-text-muted">{text.noAnswer}</p>;
  }
  return (
    <Details
      items={answers.map((answer) => ({
        name: titleOf(answer),
        value: (
          <Lines>
            <ShownAnswer answer={answer} />
            {answer.value === null && <Quiet>{text.hiddenText}</Quiet>}
            {answer.consent && <Consent {...answer.consent} />}
            {answer.notKept && (
              <Quiet>{answer.whyNotKept ? text.whyNotKept[answer.whyNotKept] : text.notKept}</Quiet>
            )}
          </Lines>
        ),
      }))}
    />
  );
}

/** The words that someone agreed to, because those can be others by now. */
function Consent({ text: words, checked, linkText, link }: NonNullable<Answer['consent']>) {
  const text = useWords(entryWords);
  return (
    <>
      <Quiet>
        {text.agreedTo(`\u2068${words}\u2069`)}
        {linkText && (
          <>
            {' '}
            <bdi>{linkText}</bdi> (<bdi dir="ltr">{link}</bdi>)
          </>
        )}
      </Quiet>
      {checked && <Quiet>{text.wasTicked}</Quiet>}
    </>
  );
}

function About({ entry }: { entry: Entry }) {
  const text = useWords(entryWords);
  const { anonymous } = useWords(contactWords);
  const { form, contact, hasContact, spam, problem, page, utm, address, app } = entry;
  const plain = (value: string | null) =>
    value ? (
      <bdi dir="ltr" className="wrap-anywhere">
        {value}
      </bdi>
    ) : (
      <Quiet>{text.unknown}</Quiet>
    );
  return (
    <Details
      items={[
        {
          name: text.form,
          value: (
            <TextLink to={`/forms/${form.id}`}>
              <bdi>{form.name}</bdi>
            </TextLink>
          ),
        },
        {
          name: text.contact,
          value: contact ? (
            <TextLink to={`/contacts/${contact.id}`}>
              <bdi>{contact.name || anonymous}</bdi>
            </TextLink>
          ) : (
            <Lines>
              <Quiet>{hasContact ? text.otherContact : text.noContact}</Quiet>
              {!hasContact && !spam && !problem && <Quiet>{text.whyNoContact}</Quiet>}
            </Lines>
          ),
        },
        ...(app ? [{ name: text.app, value: <bdi>{app.name}</bdi> }] : []),
        { name: text.page, value: plain(page) },
        ...Object.entries(utm).map(([name, value]) => ({ name, value: plain(value) })),
        { name: text.address, value: plain(address) },
      ]}
    />
  );
}

function Lines({ children }: { children: ReactNode }) {
  return <span className="flex flex-col gap-1">{children}</span>;
}
function Quiet({ children }: { children: ReactNode }) {
  return <span className="text-small wrap-anywhere text-text-muted">{children}</span>;
}
