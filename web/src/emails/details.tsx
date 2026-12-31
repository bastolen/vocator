import { useMergeFields } from '@vocator/plugin-kit/screen';
import { Field, MergeTextField, Section, Stack, useWords, type TextPart } from '@vocator/ui-kit';

import { OwnCategories } from '../categories/own-categories.tsx';
import { useWide } from '../use-phone.ts';
import { Advanced } from './advanced.tsx';
import type { Content, Draft, Email } from './draft.ts';
import { ExtraData } from './extra-data.tsx';
import { InboxCard } from './inbox-card.tsx';
import { ResultsSummary } from './results.tsx';
import { SenderOf } from './sender.tsx';
import { UtmTags } from './utm-tags.tsx';
import { emailWords } from './words.ts';

/** Everything about the email that is not in the email itself. */
export function Details({
  email,
  draft,
  name,
  revision,
  content,
  errorOf,
}: {
  email: Email;
  draft: Draft;
  name: string;
  /** The draft that was saved last. */
  revision: string;
  content: Content;
  errorOf: (at: string) => string | undefined;
}) {
  const text = useWords(emailWords);
  const fields = useMergeFields();
  // Under each other, the result comes first.
  const wide = useWide();
  // Two fields can change before the page is drawn again, so this starts from the newest.
  const set = (change: Partial<Content>) =>
    draft.change({ content: { ...draft.get().content, ...change } });
  const { subject, preview, replyTo = '' } = content;
  const inbox = <InboxCard {...{ email, revision, content }} />;
  const form = (
    <div className="grid items-start gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
      {!wide && inbox}
      <Stack gap="large">
        <Section title={text.message}>
          <Stack className="gap-5!">
            <MergeTextField
              name="subject"
              label={text.subject}
              error={errorOf('subject')}
              fields={fields}
              value={subject}
              onChange={(subject) => set({ subject: known(subject) })}
            />
            <MergeTextField
              name="preview"
              label={text.previewLine}
              error={errorOf('preview')}
              hint={text.previewLineHint}
              fields={fields}
              value={preview}
              onChange={(preview) => set({ preview: known(preview) })}
            />
            <div className="grid gap-5 sm:grid-cols-2">
              <SenderOf {...{ email, content }} onChange={(sender) => set({ sender })} />
              <Field
                name="replyTo"
                type="email"
                label={text.replyTo}
                hint={text.replyToHint}
                error={errorOf('replyTo')}
                autoComplete="off"
                maxLength={254}
                value={replyTo}
                onChange={({ target }) => set({ replyTo: target.value || undefined })}
              />
            </div>
          </Stack>
        </Section>
        <OwnCategories kind="emails" id={email.id} />
        <hr className="border-line" />
        <UtmTags
          name={name}
          content={content}
          onChange={(change) => {
            const utm = Object.fromEntries(
              Object.entries({ ...draft.get().content.utm, ...change }).filter(([, tag]) => tag),
            );
            set({ utm: Object.keys(utm).length ? utm : undefined });
          }}
        />
        <hr className="border-line" />
        <ExtraData
          data={content.data ?? noData}
          onChange={(data) => set({ data: data.length ? data : undefined })}
        />
        <hr className="border-line" />
        <Advanced usual={email.usualOpens} content={content} onChange={set} />
      </Stack>
      {wide && <div className="sticky top-6">{inbox}</div>}
    </div>
  );
  if (!email.wasSent) {
    return form;
  }
  return (
    <Stack gap="large">
      <ResultsSummary email={email} />
      <hr className="border-line" />
      {form}
    </Stack>
  );
}

const noData: NonNullable<Content['data']> = [];

/** Without formatting, both are the same. */
const known = (parts: TextPart[]) => parts as Content['subject'];
