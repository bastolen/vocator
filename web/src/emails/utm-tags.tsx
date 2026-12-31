import { ArrowCounterClockwiseIcon, PlusIcon } from '@phosphor-icons/react';
import { useRef, useState } from 'react';

import { afterDraw, Button, Field, Section, useWords } from '@vocator/ui-kit';

import { utmTags, websiteField, type Utm } from '../../../server/src/email-content.ts';
import { campaignOf, splitLink } from '../../../server/src/utm.ts';
import { joinAddress, webAddress } from '../../../server/src/web-address.ts';
import type { Content } from './draft.ts';
import { emailWords } from './words.ts';

type Tag = (typeof utmTags)[number];

/** One row for each tag, and under them what a link becomes. */
export function UtmTags({
  name,
  content,
  onChange,
}: {
  /** The name of the email, which the campaign follows. */
  name: string;
  content: Content;
  /** An empty text takes the tag away. */
  onChange: (utm: Utm) => void;
}) {
  const text = useWords(emailWords);
  const { utm = {} } = content;
  const rows = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(Boolean(utm.term || utm.content));
  const shown = utmTags.filter((tag) => open || (tag !== 'term' && tag !== 'content'));
  const follows = utm.campaign === campaignOf(name);

  const goTo = (tag: Tag) =>
    afterDraw(() => rows.current?.querySelector<HTMLElement>(`[data-tag=${tag}] input`)?.focus());

  return (
    <Section title={text.utm} intro={text.utmIntro}>
      <div
        ref={rows}
        className="divide-y divide-line overflow-clip rounded-card shadow-[0_0_0_1px_var(--color-line)]"
      >
        {shown.map((tag) => {
          const [label, about] = text.utmTags[tag];
          const isOwn = tag === 'campaign' && !follows;
          const hint = isOwn ? text.ownCampaign : about;
          return (
            <div
              key={tag}
              data-tag={tag}
              className="grid items-center gap-x-6 gap-y-2 px-6 py-4 max-sm:px-4 sm:grid-cols-[2fr_3fr]"
            >
              <div>
                {/* The field says both. */}
                <div aria-hidden>
                  <p className="font-semibold">{label}</p>
                  <p className="text-small text-text-muted">{hint}</p>
                </div>
                {isOwn && (
                  <Button
                    type="button"
                    kind="quiet"
                    size="small"
                    icon={ArrowCounterClockwiseIcon}
                    className="-ms-2.5"
                    onClick={() => {
                      onChange({ campaign: campaignOf(name) });
                      // This button goes away.
                      goTo('campaign');
                    }}
                  >
                    {text.followName}
                  </Button>
                )}
              </div>
              <Field
                hideLabel
                label={`${label}, ${hint}`}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={200}
                value={utm[tag] ?? ''}
                onChange={({ target }) => onChange({ [tag]: target.value })}
              />
            </div>
          );
        })}
        {!open && (
          <div className="px-6 py-2.5 max-sm:px-4">
            <Button
              type="button"
              kind="quiet"
              size="small"
              icon={PlusIcon}
              className="-ms-2.5"
              onClick={() => {
                setOpen(true);
                goTo('term');
              }}
            >
              {text.addTermOrContent}
            </Button>
          </div>
        )}
        <Example content={content} />
      </div>
    </Section>
  );
}

/** What the first link of the email becomes, or a link that could be in it. */
function Example({ content }: { content: Content }) {
  const text = useWords(emailWords);
  const link = firstLink(content.blocks);
  const { address, start, tags, hash } = splitLink(
    link ?? 'https://example.com/courses',
    content.utm ?? {},
  );
  return (
    <div className="bg-surface-tint px-6 py-4 max-sm:px-4">
      <p className="text-small text-text-muted">
        {tags.length ? (link ? text.linkBecomes : text.exampleBecomes) : text.linkStays}
      </p>
      <p dir="ltr" className="wrap-anywhere rtl:text-right">
        {address.replace(/^https?:\/\//i, '')}
        <span className="text-text-muted">{start}</span>
        {tags.map(({ name, value }, index) => (
          <span key={name}>
            <span className="text-text-muted">
              {index > 0 && '&'}
              {name}=
            </span>
            <b className="font-semibold text-link">{value}</b>
          </span>
        ))}
        <span className="text-text-muted">{hash}</span>
      </p>
    </div>
  );
}

/** The first web link in the blocks, wherever it is in them. */
function firstLink(value: unknown): string | undefined {
  if (typeof value !== 'object' || !value) {
    return undefined;
  }
  for (const [key, inside] of Object.entries(value)) {
    const found =
      key === 'link' && typeof inside === 'string' ? isWeb(inside.trim()) : firstLink(inside);
    if (found) {
      return found;
    }
  }
}
/** With the default address, when a merge tag says to which website the link goes. */
function isWeb(link: string) {
  const website = websiteField(link);
  if (website) {
    const start = webAddress(website.fallback);
    return start && joinAddress(start, website.rest);
  }
  return /^https?:\/\/./i.test(link) ? link : undefined;
}
