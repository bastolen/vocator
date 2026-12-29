import { ArrowsClockwiseIcon } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';

import {
  Button,
  Content,
  cx,
  IconButton,
  Section,
  TextLink,
  useLanguage,
  useWords,
} from '@vocator/ui-kit';

import { useArranging } from './arrange.tsx';
import { usePart } from './use-part.ts';
import { dashboardWords } from './words.ts';

type Counted = ReturnType<typeof usePart<unknown>>;

/** Says how old the numbers are, and counts them again. */
export function Updated({
  part: { countedAt, busy, failed, state, refresh },
  title,
  hideAge,
}: {
  part: Pick<Counted, 'countedAt' | 'busy' | 'failed' | 'state' | 'refresh'>;
  /** What the button updates, for a screen reader. */
  title: string;
  /** On a phone there is only room for the button, and a screen reader still says it. */
  hideAge?: boolean;
}) {
  const text = useWords(dashboardWords);
  const { locale } = useLanguage();
  const [asked, setAsked] = useState(false);
  const [, setRound] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setRound((round) => round + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  function ageOf(moment: number) {
    // eslint-disable-next-line react-hooks/purity -- Something else draws this again as time goes by.
    const minutes = Math.floor((Date.now() - moment) / 60_000);
    const ago = new Intl.RelativeTimeFormat(locale, { numeric: 'always' });
    if (minutes < 1) {
      return text.updatedNow;
    }
    if (minutes < 60) {
      return text.updated(ago.format(-minutes, 'minute'));
    }
    const hours = Math.floor(minutes / 60);
    return text.updated(
      hours < 24 ? ago.format(-hours, 'hour') : ago.format(-Math.floor(hours / 24), 'day'),
    );
  }
  const age = countedAt === undefined ? '' : ageOf(countedAt);

  // The icon ends where the text below it ends, and not the space around it.
  return (
    <div
      className={cx(
        '-me-2.5 flex items-center gap-1 text-small text-text-muted',
        // In line with the title next to it.
        hideAge && '-mb-1.5',
      )}
    >
      <span className={hideAge ? 'max-sm:sr-only' : 'max-sm:grow'}>{age}</span>
      <IconButton
        icon={ArrowsClockwiseIcon}
        label={text.refresh(title)}
        aria-busy={busy || undefined}
        className={busy ? 'text-link [&>svg]:animate-spin' : 'text-link'}
        onClick={() => {
          setAsked(true);
          void refresh();
        }}
      />
      {/* Only after someone asked for it, because the parts also update by themselves. */}
      <span role="status" className="sr-only">
        {asked && (busy ? text.updating : failed || state === 'failed' ? text.notUpdated : age)}
      </span>
    </div>
  );
}

/** The numbers stay, with a line that says that they are not the newest. */
export function NotUpdated({ part }: { part: Pick<Counted, 'failed' | 'refresh'> }) {
  const text = useWords(dashboardWords);
  if (!part.failed) {
    return null;
  }
  return (
    <p className="flex flex-wrap items-center gap-x-1 text-small text-text-muted">
      {text.notUpdated}
      <Button kind="quiet" size="small" onClick={() => void part.refresh()}>
        {text.tryAgain}
      </Button>
    </p>
  );
}

/** A part of the dashboard: a title, how old it is, what is in it and the page with everything. */
export function Part<Data>({
  id,
  title,
  link,
  children,
}: {
  id: string;
  title: string;
  /** The page with everything, when there is something. */
  link?: { to: string; title: string };
  children: (data: Data) => ReactNode;
}) {
  const text = useWords(dashboardWords);
  const part = usePart<Data>(id);
  const arranging = useArranging();
  const inside = (
    <>
      <NotUpdated part={part} />
      <Content
        state={part.state}
        data={part.data}
        problem={text.notCounted}
        onRetry={() => void part.refresh()}
      >
        {children}
      </Content>
    </>
  );
  if (arranging) {
    return arranging.frame(id, title, inside);
  }
  return (
    <Section title={title} actions={<Updated part={part} title={title} hideAge />}>
      {inside}
      {link && part.state === 'ready' && (
        <p>
          <TextLink alone to={link.to}>
            {link.title}
          </TextLink>
        </p>
      )}
    </Section>
  );
}
