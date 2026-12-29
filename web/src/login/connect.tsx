import { CheckIcon, PlugsConnectedIcon, WarningIcon, XIcon } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';

import { api, useUser } from '@vocator/plugin-kit/screen';
import { Button, Glyph, Loading, Notice, TextLink, useLanguage, useWords } from '@vocator/ui-kit';

import { sure } from '../sure.ts';
import { useLogOut } from '../use-log-out.ts';
import { useTask } from '../use-task.ts';
import { words } from '../words.ts';
import { LoginLayout } from './layout.tsx';

interface Permission {
  key: string;
  title: string;
  titles: Record<string, string>;
  /** Whether this person may do it. If not, the app cannot either. */
  mayYou: boolean;
}

interface Question {
  app: { id: string; name: string };
  /** The site where someone goes after the answer. */
  returnTo: string;
  groups: {
    id: string;
    title: string;
    titles: Record<string, string>;
    permissions: Permission[];
  }[];
  /** What the app asked, signed by the server. */
  query: string;
}

const leave = (url: string) => location.assign(url);

/** Another app sends someone here, to let it work in Vocator for them. */
export function ConnectPage({ go = leave }: { go?: (url: string) => void }) {
  const text = useWords(words);
  const user = useUser();
  const logOut = useLogOut();
  const { run, busy, problem } = useTask();
  const [question, setQuestion] = useState<Question>();
  const [going, setGoing] = useState(false);
  const asked = useRef(false);

  function goBack(url: string) {
    setGoing(true);
    go(url);
  }

  useEffect(() => {
    if (asked.current) {
      return;
    }
    asked.current = true;
    void run(async () => {
      const json = { query: location.search.slice(1) };
      const answer = await api<Question | { url: string }>('/connect', { json });
      // Someone allowed this app before, or the app made a mistake that it has to hear about.
      if ('url' in answer) {
        goBack(answer.url);
      } else {
        setQuestion(answer);
      }
    });
  });

  const answer = (allow: boolean) =>
    run(async () => {
      const json = { query: sure(question).query, allow };
      goBack((await api<{ url: string }>('/connect/answer', { json })).url);
    });

  if (!question) {
    return problem ? (
      <LoginLayout icon={WarningIcon} tone="quiet" title={text.connectFailed} intro={problem}>
        <p className="mt-5 text-text-muted">{text.connectFailedText}</p>
        <TextLink alone to="/" className="mt-7 self-start">
          {text.toVocator}
        </TextLink>
      </LoginLayout>
    ) : (
      <main className="p-14 max-sm:p-4">
        <Loading />
      </main>
    );
  }

  const { app, returnTo, groups } = question;
  return (
    <LoginLayout
      icon={PlugsConnectedIcon}
      title={text.connectTitle(app.name)}
      intro={text.connectText}
    >
      <div className="mt-6 flex flex-col gap-5">
        {problem && <Notice tone="bad" title={problem} />}
        <Wishes groups={groups} />
        <p className="text-text-muted">{text.connectLimits}</p>
        <div className="flex flex-col gap-2">
          <Button
            size="large"
            className="h-[50px]! w-full"
            busy={busy || going}
            onClick={() => answer(true)}
          >
            {text.connectAllow}
          </Button>
          <Button
            kind="second"
            className="h-[50px]! w-full"
            disabled={busy || going}
            onClick={() => answer(false)}
          >
            {text.connectRefuse}
          </Button>
        </div>
        <p className="text-text-muted">
          {text.connectBack} <bdi className="font-semibold break-all text-text">{returnTo}</bdi>
        </p>
        <div className="flex flex-col items-start border-t border-line pt-4 text-text-muted">
          <span>
            {text.connectAs} <bdi className="break-all">{user.email}</bdi>
          </span>
          <Button kind="quiet" size="small" className="-ms-3" onClick={() => logOut(true)}>
            {text.connectOther}
          </Button>
        </div>
      </div>
    </LoginLayout>
  );
}

/** What the app may do, and what it cannot do because this person cannot. */
function Wishes({ groups }: Pick<Question, 'groups'>) {
  const text = useWords(words);
  const { language, locale } = useLanguage();
  const list = new Intl.ListFormat(locale, { type: 'unit' });
  const parts = (mayYou: boolean) =>
    groups.flatMap(({ id, title, titles, permissions }) => {
      const those = permissions.filter((permission) => permission.mayYou === mayYou);
      if (!those.length) {
        return [];
      }
      const names = those.map(({ title, titles }) => titles[language] ?? title);
      return [{ id, title: titles[language] ?? title, names: list.format(names) }];
    });
  const [can, cannot] = [parts(true), parts(false)];
  return (
    <>
      {[
        { title: text.connectMay, icon: CheckIcon, look: 'text-success', rows: can },
        { title: text.connectMayNot, icon: XIcon, look: 'text-text-muted', rows: cannot },
      ].map(
        ({ title, icon, look, rows }) =>
          rows.length > 0 && (
            <section key={title}>
              <h2 className="mb-2 font-semibold">{title}</h2>
              <ul className="flex flex-col gap-1.5">
                {rows.map(({ id, title, names }) => (
                  <li key={id} className="flex items-start gap-2.5">
                    <Glyph icon={icon} size={18} className={`mt-0.5 shrink-0 ${look}`} />
                    <span className="min-w-0">
                      <bdi className="font-semibold">{title}</bdi>: <bdi>{names}</bdi>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ),
      )}
      {!can.length && <Notice title={text.connectNothing} />}
    </>
  );
}
