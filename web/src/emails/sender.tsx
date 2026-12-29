import { SelectField, useLanguage, useWords } from '@vocator/ui-kit';

import type { Content, Email } from './draft.ts';
import { emailWords } from './words.ts';

type Senders = Pick<Email, 'senders' | 'usualSender'>;

/** Who the email comes from. A sender that is not there any more gives way to the default. */
export function senderOf({ senders, usualSender }: Senders, { sender }: Pick<Content, 'sender'>) {
  const find = (wanted?: string | null) => senders.find(({ id }) => id === wanted);
  return find(sender) ?? find(usualSender);
}

/** With one sender, there is nothing to choose. */
export function SenderOf({
  email,
  content,
  onChange,
}: {
  email: Senders;
  content: Pick<Content, 'sender'>;
  /** Nothing is the default for this kind of email. */
  onChange: (sender: Content['sender']) => void;
}) {
  const text = useWords(emailWords);
  const { language } = useLanguage();
  const { senders } = email;
  const sender = senderOf(email, content);
  const usual = senderOf(email, {});
  const detail = sender
    ? text.senderDetail(
        `\u2068${sender.address}\u2069`,
        sender.service.titles?.[language] ?? sender.service.title,
      )
    : text.noSenderHint;

  if (senders.length > 1) {
    const isThere = senders.some(({ id }) => id === content.sender);
    const nameOf = ({ name, address }: Email['senders'][number]) => name || address;
    return (
      <SelectField
        label={text.sender}
        hint={detail}
        value={isThere ? content.sender : ''}
        onChange={(id) => onChange((id || undefined) as Content['sender'])}
        options={[
          ...(usual ? [{ value: '', label: text.usual(nameOf(usual)) }] : []),
          ...senders.map((sender) => {
            // Two senders can have the same name.
            const isTwin = senders.some((other) => other !== sender && other.name === sender.name);
            const { id, name, address } = sender;
            return { value: id, label: name && isTwin ? `${name} (${address})` : nameOf(sender) };
          }),
        ]}
      />
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p className="text-[13.5px] leading-[18px] font-semibold">{text.sender}</p>
      <p className="flex min-h-10 items-center wrap-anywhere max-sm:min-h-0">
        <bdi>{sender ? sender.name || sender.address : text.noSender}</bdi>
      </p>
      <p className="text-small wrap-anywhere text-text-muted">{detail}</p>
    </div>
  );
}
