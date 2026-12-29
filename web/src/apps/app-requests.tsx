import { WebhooksLogoIcon } from '@phosphor-icons/react';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useSearchParams } from 'react-router';

import { api, useApi, useUser } from '@vocator/plugin-kit/screen';
import {
  Button,
  Content,
  Empty,
  Notice,
  SelectField,
  Stack,
  Status,
  Table,
  useLanguage,
  useWords,
  type Column,
} from '@vocator/ui-kit';

import { sure } from '../sure.ts';
import { useWide } from '../use-phone.ts';
import { useTask } from '../use-task.ts';
import { useAppWords, type Access } from './apps.ts';
import { appWords } from './words.ts';

interface AppRequest {
  id: string;
  at: string;
  /** Such as `GET /contacts/{id}`. Empty when there is no such request. */
  request: string | null;
  status: number;
  code: string | null;
  milliseconds: number;
  /** Only for administrators. */
  address?: string | null;
}

interface Answer {
  requests: AppRequest[];
  more: boolean;
  days: number;
}

/** What an app asked for in the last days. */
export function AppRequests({ id, access }: { id: string; access: Access }) {
  const text = useAppWords(access);
  const [values, setValues] = useSearchParams();
  const show = values.get('show') === 'errors' ? 'errors' : '';
  const path = `/apps/${id}/requests?${new URLSearchParams(show && { show })}`;
  const newest = useApi<Answer>(path);
  const area = useRef<HTMLDivElement>(null);
  const isEmpty = newest.state === 'ready' && !newest.data?.requests.length;
  const change = (show: string) =>
    setValues({ tab: 'requests', ...(show && { show }) }, { replace: true });

  return (
    <div className="flex flex-col gap-5">
      <p className="text-text-muted">{text.requestsText(newest.data?.days ?? 7)}</p>
      <div className="w-full max-w-[260px]">
        <SelectField
          label={text.show}
          value={show}
          onChange={change}
          options={[
            { value: '', label: text.allRequests },
            { value: 'errors', label: text.onlyErrors },
          ]}
        />
      </div>
      <div ref={area} tabIndex={-1} className="min-w-0 rounded-control outline-offset-4">
        <Content
          {...newest}
          state={isEmpty ? 'empty' : newest.state}
          empty={
            <Empty
              icon={WebhooksLogoIcon}
              title={show ? text.noErrors : text.noRequests}
              action={
                show && (
                  <Button
                    kind="second"
                    onClick={() => {
                      // The button goes away, so the keyboard waits here for what comes.
                      area.current?.focus();
                      change('');
                    }}
                  >
                    {text.showAll}
                  </Button>
                )
              }
            >
              {show ? text.noErrorsText : text.noRequestsText}
            </Empty>
          }
        >
          {(answer) => <Requests key={path} path={path} newest={answer} />}
        </Content>
      </div>
    </div>
  );
}

function Requests({ path, newest }: { path: string; newest: Answer }) {
  const text = useWords(appWords);
  const { number, date } = useLanguage();
  const { admin } = useUser();
  const wide = useWide();
  const [older, setOlder] = useState<Answer>();
  const { busy, run, problem } = useTask();
  const end = useRef<HTMLParagraphElement>(null);
  const requests = [...newest.requests, ...(older?.requests ?? [])];
  const { more } = older ?? newest;

  const showOlder = () =>
    run(async () => {
      const next = await api<Answer>(`${path}&before=${sure(requests.at(-1)).id}`);
      flushSync(() =>
        setOlder({ ...next, requests: [...(older?.requests ?? []), ...next.requests] }),
      );
      // The button is gone then, so the keyboard goes to what is in its place.
      if (!next.more) {
        end.current?.focus();
      }
    });

  const moment = ({ at }: AppRequest) => (
    <time dateTime={at} className="text-text-muted">
      {date(at, {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
      })}
    </time>
  );
  const result = ({ status, code }: AppRequest) => (
    <Status tone={status < 400 ? 'good' : status < 500 ? 'wait' : 'bad'}>
      {status < 400 ? text.worked : ((code && text.codes[code]) ?? code ?? text.result)} ({status})
    </Status>
  );
  const took = ({ milliseconds }: AppRequest) => text.milliseconds(number(milliseconds));
  const columns: Column<AppRequest>[] = [
    {
      ...{ id: 'request', title: text.request, width: wide ? '34%' : '100%' },
      cell: (row) => (
        <>
          {row.request ? (
            <code dir="ltr" className="font-mono text-small break-all">
              {row.request}
            </code>
          ) : (
            text.unknownRequest
          )}
          {!wide && (
            <span className="flex flex-wrap gap-x-3 text-small">
              {moment(row)}
              {result(row)}
              <span className="text-text-muted">{took(row)}</span>
              {admin && row.address && (
                <bdi dir="ltr" className="break-all text-text-muted">
                  {row.address}
                </bdi>
              )}
            </span>
          )}
        </>
      ),
    },
    { ...{ id: 'result', title: text.result, width: '26%' }, cell: result },
    { ...{ id: 'when', title: text.when, width: '18%' }, cell: moment },
    { ...{ id: 'took', title: text.took, width: '9%', align: 'right' }, cell: took },
  ];
  if (admin) {
    columns.push({
      ...{ id: 'address', title: text.ipAddress },
      cell: ({ address }) => (
        <bdi dir="ltr" className="break-all text-text-muted">
          {address}
        </bdi>
      ),
    });
  }

  return (
    <Stack gap="large">
      <p role="status" className="sr-only">
        {text.shown(requests.length, number(requests.length))}
      </p>
      <Table
        label={text.requests}
        columns={wide ? columns : columns.slice(0, 1)}
        rows={requests}
        rowId={({ id }) => id}
      />
      {problem && <Notice tone="bad" title={problem} />}
      {more ? (
        <Button kind="second" busy={busy} onClick={showOlder} className="self-start">
          {text.showOlder}
        </Button>
      ) : (
        <p ref={end} tabIndex={-1} className="rounded-control text-text-muted">
          {text.noOlder}
        </p>
      )}
    </Stack>
  );
}
