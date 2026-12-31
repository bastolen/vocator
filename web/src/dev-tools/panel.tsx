import { CaretRightIcon, CheckIcon, WrenchIcon, XIcon } from '@phosphor-icons/react';
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';

import { Button, IconButton, Notice } from '@vocator/ui-kit';

import { sure } from '../sure.ts';
import { add, addExamples, loadAbout, signIn, type About } from './api.ts';
import { pageAfterSignIn } from './next-page.ts';

const hiddenKey = 'vocator-dev-tools-hidden';
/** What the server adds at once. */
const mostAtOnce = 1000;
const most = 100_000;

const format = (value: number) => value.toLocaleString('en-GB');

/**
 * A narrow tab on the left edge. It fits in the margin of every page, next to the messages of Vocator
 * and above the menu of a phone. Only in English and always on the left, like the code next to it.
 */
export function DevTools({ about: first }: { about: About }) {
  const [about, setAbout] = useState(first);
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(() => localStorage.getItem(hiddenKey) === 'yes');
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();

  const show = () => {
    localStorage.removeItem(hiddenKey);
    setHidden(false);
    setOpen(true);
    loadAbout().then(setAbout, () => {});
  };
  const close = () => {
    setOpen(false);
    button.current?.focus();
  };
  const hide = () => {
    localStorage.setItem(hiddenKey, 'yes');
    setOpen(false);
    setHidden(true);
  };

  useEffect(() => {
    if (open) {
      panel.current?.focus();
    }
  }, [open]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.metaKey || event.altKey || event.key !== '.') {
        return;
      }
      event.preventDefault();
      if (open) {
        close();
      } else {
        show();
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <aside lang="en" dir="ltr" aria-label="Developer tools" className="print:hidden">
      <button
        ref={button}
        type="button"
        hidden={hidden}
        aria-expanded={open}
        aria-controls={id}
        aria-keyshortcuts="Control+."
        title="Developer tools (Ctrl + .)"
        onClick={() => (open ? close() : show())}
        className="fixed bottom-6 left-0 z-40 grid h-11 w-6 place-items-center rounded-r-control bg-toast text-white shadow-float max-sm:bottom-[90px] max-sm:w-4 forced-colors:border"
      >
        <WrenchIcon aria-hidden size={16} />
        <span className="sr-only">Developer tools</span>
      </button>
      {open && (
        // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape closes it
        <div
          ref={panel}
          id={id}
          role="dialog"
          aria-labelledby={`${id}-title`}
          tabIndex={-1}
          data-surface="white"
          onKeyDown={(event) => event.key === 'Escape' && close()}
          // Ends above the messages of Vocator.
          className="fixed bottom-24 left-8 z-40 flex max-h-[calc(100dvh-108px)] w-[360px] max-w-[calc(100vw-44px)] flex-col gap-5 overflow-y-auto rounded-card border border-line bg-float p-4 text-text shadow-float outline-none max-sm:bottom-40 max-sm:max-h-[calc(100dvh-172px)]"
        >
          <div className="-me-2 -mb-2 flex items-center justify-between">
            <h2 id={`${id}-title`} className="text-[17px] font-semibold">
              Developer tools
            </h2>
            <IconButton icon={XIcon} label="Close" onClick={close} />
          </div>
          <Place about={about} />
          <SignIn about={about} />
          {about.users.length > 0 && <ExampleData about={about} />}
          <div className="flex items-center justify-between gap-3 border-t border-line pt-3">
            <p className="text-small text-text-muted">
              <kbd>Ctrl</kbd> + <kbd>.</kbd> opens this from every page.
            </p>
            <Button kind="second" size="small" onClick={hide}>
              Hide button
            </Button>
          </div>
        </div>
      )}
    </aside>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="font-semibold">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** A part that opens and closes. It starts the same way each time the panel opens. */
function FoldingPart({
  title,
  open,
  children,
}: {
  title: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details open={open} className="group/part">
      <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 rounded-control hover:bg-quiet-hover max-sm:min-h-11 [&::-webkit-details-marker]:hidden">
        <CaretRightIcon
          aria-hidden
          size={13}
          className="shrink-0 text-link transition-transform group-open/part:rotate-90"
        />
        <h3 className="font-semibold">{title}</h3>
      </summary>
      <div className="flex flex-col gap-2 pt-2">{children}</div>
    </details>
  );
}

function Place({ about: { branch, database, address, inbox } }: { about: About }) {
  const rows = { Branch: branch ?? 'Unknown', Database: database, Address: address };
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-small">
      {Object.entries(rows).map(([name, value]) => (
        <div key={name} className="contents">
          <dt className="text-text-muted">{name}</dt>
          <dd className="break-words">{value}</dd>
        </div>
      ))}
      <dt className="text-text-muted">Emails</dt>
      <dd>
        <a href={inbox} target="_blank" rel="noreferrer" className="text-link underline">
          Open Mailpit
        </a>
      </dd>
    </dl>
  );
}

/** Runs one thing at a time, and keeps what went wrong to show it. */
function useTask() {
  const [busy, setBusy] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [last, setLast] = useState<string>();
  const run = async (what: string, task: () => Promise<void>) => {
    if (busy) {
      return;
    }
    setBusy(what);
    setLast(what);
    setProblem(undefined);
    await task().catch((error: Error) => setProblem(error.message));
    setBusy(undefined);
  };
  return { busy, last, run, problem: problem && <Notice tone="bad">{problem}</Notice> };
}

const openAgain = () => {
  const next = pageAfterSignIn();
  if (next) {
    location.assign(next);
  } else {
    location.reload();
  }
};

function SignIn({ about: { user: current, users } }: { about: About }) {
  const { busy, run, problem } = useTask();
  if (!users.length) {
    return (
      <Part title="Example data">
        <p>This database is empty.</p>
        <Button
          busy={busy === 'examples'}
          onClick={() =>
            run('examples', async () => {
              await addExamples();
              const { users } = await loadAbout();
              // The first one is the administrator.
              await signIn(sure(users[0]).id);
              openAgain();
            })
          }
        >
          Add example users and contacts, and sign in
        </Button>
        {problem}
      </Part>
    );
  }
  return (
    <FoldingPart title="Sign in as" open>
      <ul className="flex flex-col gap-1">
        {users.map(({ id, name, role }) => (
          <li key={id} className="flex min-h-9 items-center gap-3 max-sm:min-h-11">
            <span className="grow">
              <bdi className="font-medium">{name}</bdi>{' '}
              <span className="ms-1 text-small text-text-muted">{role}</span>
            </span>
            {id === current ? (
              <span className="flex min-h-8 items-center gap-1 text-small">
                <CheckIcon aria-hidden size={14} /> Signed in
              </span>
            ) : (
              <Button
                kind="second"
                size="small"
                aria-label={`Sign in as ${name}`}
                busy={busy === id}
                onClick={() =>
                  run(id, async () => {
                    await signIn(id);
                    openAgain();
                  })
                }
              >
                Sign in
              </Button>
            )}
          </li>
        ))}
      </ul>
      {problem}
    </FoldingPart>
  );
}

function ExampleData({ about: { tools, database, hasOwnData } }: { about: About }) {
  const { busy, run, problem, last: failed } = useTask();
  const [asking, setAsking] = useState<{ key: string; count: number }>();
  const [news, setNews] = useState<{ key: string; text: string; done?: boolean }>();

  const start = (key: string, count: number, confirmed?: string) =>
    run(key, async () => {
      setAsking(undefined);
      let added = 0;
      try {
        while (added < count) {
          setNews({ key, text: `${format(added)} of ${format(count)} added…` });
          const now = Math.min(count - added, mostAtOnce);
          const more = (await add(key, now, confirmed)).added;
          added += more;
          // There are no more to add to.
          if (more < now) {
            break;
          }
        }
      } finally {
        // Also after a problem halfway, because what is added stays.
        setNews({ key, text: `${format(added)} added.`, done: added > 0 });
      }
    });

  return (
    <FoldingPart title="Add example data">
      <p className="text-small text-text-muted">This only adds. Everything that is there stays.</p>
      {tools.map((tool) => (
        <AddTool
          key={tool.key}
          tool={tool}
          busy={busy === tool.key}
          onAdd={(count) =>
            hasOwnData ? setAsking({ key: tool.key, count }) : start(tool.key, count)
          }
        >
          {asking?.key === tool.key && (
            <Question
              title={`Add ${format(asking.count)} to your own data?`}
              onYes={() => start(asking.key, asking.count, database)}
              onNo={() => setAsking(undefined)}
              yes={`Add to ${database}`}
            >
              The database <b>{database}</b> has users that you made yourself. There is no button to
              take this out again.
            </Question>
          )}
          <div role="status" className="flex items-center justify-between gap-3 empty:hidden">
            {news?.key === tool.key && (
              <>
                {news.text}
                {news.done && (
                  <Button
                    type="button"
                    kind="second"
                    size="small"
                    onClick={() => location.reload()}
                  >
                    Reload page
                  </Button>
                )}
              </>
            )}
          </div>
          {failed === tool.key && problem}
        </AddTool>
      ))}
    </FoldingPart>
  );
}

function AddTool({
  tool: { title, description, count: usual },
  busy,
  onAdd,
  children,
}: {
  tool: About['tools'][number];
  busy: boolean;
  onAdd: (count: number) => void;
  children: ReactNode;
}) {
  const id = useId();
  const [count, setCount] = useState(String(usual));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!busy) {
      onAdd(Number(count));
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-2 border-t border-line pt-2">
      <div className="flex items-center gap-2">
        <div className="min-w-0 grow">
          <label htmlFor={id} className="font-medium">
            {title}
          </label>
          <p id={`${id}-about`} className="text-small text-text-muted">
            {description}
          </p>
        </div>
        <input
          id={id}
          type="number"
          required
          min={1}
          max={most}
          value={count}
          onChange={(event) => setCount(event.target.value)}
          aria-describedby={`${id}-about`}
          className="h-8 w-21 shrink-0 rounded-control border border-control-border bg-field px-2 max-sm:h-11"
        />
        <Button kind="second" size="small" busy={busy} className="max-sm:h-11">
          Add<span className="sr-only"> {title.toLowerCase()}</span>
        </Button>
      </div>
      {children}
    </form>
  );
}

function Question({
  title,
  children,
  yes,
  onYes,
  onNo,
}: {
  title: string;
  children: ReactNode;
  yes: string;
  onYes: () => void;
  onNo: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);
  return (
    <div ref={box} tabIndex={-1} role="group" aria-label={title} className="outline-none">
      <Notice tone="wait" title={title} stacked>
        <p>{children}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button type="button" kind="second" size="small" onClick={onNo}>
            Cancel
          </Button>
          <Button type="button" size="small" onClick={onYes}>
            {yes}
          </Button>
        </div>
      </Notice>
    </div>
  );
}
