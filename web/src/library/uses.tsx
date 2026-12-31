import { TextLink, useLanguage, useWords } from '@vocator/ui-kit';

import type { MediaUses } from '../../../server/src/media-uses.ts';
import { libraryWords } from './words.ts';

export const countUses = ({ hidden, ...uses }: MediaUses) =>
  hidden + Object.values(uses).reduce((total, some) => total + some.length, 0);

/** How many times an email with the file went out. */
export const countSent = ({ emails }: MediaUses) =>
  emails.reduce((total, { sent }) => total + sent, 0);

/** Every place that has the file, with a link to it. */
export function Uses({ uses }: { uses: MediaUses }) {
  const text = useWords(libraryWords);
  const { number } = useLanguage();
  const about = ({ published, inBin }: { published: boolean; inBin?: boolean }) => [
    published && text.published,
    inBin && text.inBin,
  ];
  const rows = [
    ...uses.emails.map(({ live, sent, inBin, ...one }) => ({
      ...{ ...one, kind: text.email, to: inBin ? undefined : `/emails/${one.id}` },
      details: [
        live ? text.published : text.older,
        sent > 0 && text.sentTo(sent, number(sent)),
        inBin && text.inBin,
      ],
    })),
    ...uses.drafts.map((one) => ({
      ...one,
      kind: text.draft,
      to: `/emails/${one.id}`,
      details: [],
    })),
    ...uses.templates.map((one) => ({ ...one, kind: text.template, to: undefined, details: [] })),
    ...uses.patterns.map((one) => ({
      ...{ ...one, kind: text.pattern, to: one.ofTheme ? undefined : `/patterns/${one.id}` },
      details: about(one),
    })),
    ...uses.forms.map((one) => ({
      ...{ ...one, kind: text.form, to: one.inBin ? undefined : `/forms/${one.id}` },
      details: about(one),
    })),
    ...uses.pages.map((one) => ({
      ...{ ...one, kind: text.page, to: one.inBin ? undefined : `/pages/${one.id}` },
      details: about(one),
    })),
    ...uses.campaigns.map((one) => ({
      ...{ ...one, kind: text.campaign, to: `/campaigns/${one.id}` },
      details: about(one),
    })),
  ];
  if (!countUses(uses)) {
    return <p>{text.noUses}</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex max-h-64 list-disc flex-col gap-1 overflow-y-auto ps-5">
        {rows.map(({ id, name, kind, to, details }) => (
          <li key={`${kind} ${id}`} className="wrap-anywhere">
            {kind}:{' '}
            {to ? (
              <TextLink to={to}>
                <bdi>{name}</bdi>
              </TextLink>
            ) : (
              <bdi className="font-semibold">{name}</bdi>
            )}
            {details.filter(Boolean).length > 0 && ` (${details.filter(Boolean).join(', ')})`}
          </li>
        ))}
      </ul>
      {uses.hidden > 0 && (
        <p className="text-text-muted">{text.hiddenUses(uses.hidden, number(uses.hidden))}</p>
      )}
    </div>
  );
}
