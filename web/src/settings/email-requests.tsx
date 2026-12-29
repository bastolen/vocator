import { EnvelopeSimpleIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';

import { api, useApi } from '@vocator/plugin-kit/screen';
import {
  Button,
  Card,
  Content,
  Details,
  Empty,
  Notice,
  Person,
  Section,
  Stack,
  toast,
  useWords,
} from '@vocator/ui-kit';

import { sure } from '../sure.ts';
import { useTask } from '../use-task.ts';
import { useWhen } from '../when.ts';
import { words } from '../words.ts';
import { Address } from './address.tsx';

interface Request {
  id: string;
  requestedAt: string;
  name: string;
  /** The address they have, and the one they want. */
  before: string;
  after: string;
  /** Whether someone else has it already. */
  taken: boolean;
}

/** Who wants another email address, on the page Users. An email brings someone to one of them. */
export function EmailRequests({ onApproved }: { onApproved: () => void }) {
  const text = useWords(words);
  const requests = useApi<Request[]>('/users/email-requests');
  const [values, setValues] = useSearchParams();
  const wanted = values.get('request');
  const top = useRef<HTMLDivElement>(null);

  function done(approved: boolean, title: string) {
    requests.reload();
    if (wanted) {
      setValues({}, { replace: true });
    }
    // The buttons go away with the request, so the keyboard goes on from here.
    top.current?.focus();
    toast({ title });
    if (approved) {
      onApproved();
    }
  }

  const { state, data } = requests;
  const isGone = Boolean(wanted && data && !data.some(({ id }) => id === wanted));
  // Most of the time there are none, and then the page is only about users.
  const isQuiet = !wanted && (state === 'loading' || state === 'empty');
  return (
    <div
      ref={top}
      tabIndex={-1}
      className="rounded-control outline-none empty:-mb-6 max-sm:empty:-mb-4"
    >
      {!isQuiet && (
        <Section
          title={text.emailRequests}
          intro={data?.length ? text.emailRequestsIntro : undefined}
        >
          {isGone && sure(data).length > 0 && <Notice title={text.requestGone} />}
          <Content
            {...requests}
            empty={
              <Empty icon={EnvelopeSimpleIcon} title={text.requestGone}>
                {text.requestGoneText}
              </Empty>
            }
          >
            {(requests) => (
              <Stack>
                {requests.map((request) => (
                  <RequestCard
                    key={request.id}
                    request={request}
                    wanted={request.id === wanted}
                    onDone={done}
                  />
                ))}
              </Stack>
            )}
          </Content>
        </Section>
      )}
    </div>
  );
}

function RequestCard({
  request: { id, name, before, after, requestedAt, taken },
  wanted,
  onDone,
}: {
  request: Request;
  wanted: boolean;
  onDone: (approved: boolean, title: string) => void;
}) {
  const text = useWords(words);
  const when = useWhen();
  const card = useRef<HTMLDivElement>(null);
  const { run, busy, problem } = useTask();
  const [choice, setChoice] = useState<'approve' | 'decline'>();

  useEffect(() => {
    if (wanted) {
      card.current?.focus();
    }
  }, [wanted]);

  async function decide(choice: 'approve' | 'decline') {
    setChoice(choice);
    const approved = choice === 'approve';
    const reason = approved
      ? { text: text.reasonApprove(name), action: text.approve }
      : { text: text.reasonDecline(name), action: text.decline };
    const work = () => api(`/users/email-requests/${id}/${choice}`, { method: 'POST', reason });
    if (!(await run(work))) {
      return;
    }
    onDone(approved, approved ? text.requestApproved(name) : text.requestDeclined(name));
  }

  return (
    <div
      ref={card}
      tabIndex={-1}
      role="group"
      aria-label={name}
      className="max-w-[680px] rounded-card"
    >
      <Card className="flex flex-col gap-4">
        <Person name={name} detail={text.requestedOn(when.day(requestedAt))} />
        <Details
          items={[
            { name: text.currentEmail, value: <Address>{before}</Address> },
            {
              name: text.newEmail,
              value: (
                <b className="font-semibold">
                  <Address>{after}</Address>
                </b>
              ),
            },
          ]}
        />
        {taken && <Notice tone="wait" title={text.requestTaken} />}
        {problem && <Notice tone="bad" title={problem} />}
        <div className="flex flex-wrap justify-end gap-2 max-sm:*:grow">
          <Button
            kind="second"
            aria-label={text.declineFor(name)}
            busy={busy && choice === 'decline'}
            onClick={() => void decide('decline')}
          >
            {text.decline}
          </Button>
          {!taken && (
            <Button
              aria-label={text.approveFor(name)}
              busy={busy && choice === 'approve'}
              onClick={() => void decide('approve')}
            >
              {text.approve}
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}
