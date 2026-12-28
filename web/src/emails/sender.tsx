import { useLanguage, useWords } from '@vocator/ui-kit'
import type { Email } from './draft.ts'
import { emailWords } from './words.ts'

/** Who the email comes from. There is one sender for all emails, so nobody can choose it here. */
export function SenderOf({ sender }: Pick<Email, 'sender'>) {
  const text = useWords(emailWords)
  const { language } = useLanguage()
  const service = sender && (sender.service.titles?.[language] ?? sender.service.title)
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <p className="text-[13.5px] leading-[18px] font-semibold">{text.sender}</p>
      <p className="flex min-h-10 items-center wrap-anywhere max-sm:min-h-0">
        <bdi>{sender ? sender.name || sender.address : text.noSender}</bdi>
      </p>
      <p className="text-small text-text-muted wrap-anywhere">
        {sender ? text.senderDetail(`\u2068${sender.address}\u2069`, service!) : text.noSenderHint}
      </p>
    </div>
  )
}
