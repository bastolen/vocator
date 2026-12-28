import { useApi, useUser } from '@vocator/plugin-kit/screen'
import { cx, TextLink, useLanguage, useWords } from '@vocator/ui-kit'
import type { FormResults as Results } from '../../../server/src/form-counts.ts'
import { actionWords } from './action-words.ts'

/** How many times a form was seen, started and sent lately. */
export function FormResults({ id }: { id: string }) {
  const text = useWords(actionWords)
  const { number } = useLanguage()
  const { may } = useUser()
  const { data, state } = useApi<Results>(`/forms/${id}/results`)
  if (state === 'failed') return <p className="text-text-muted">{text.resultsFailed}</p>
  const top = Math.max(1, data?.seen ?? 0)
  return (
    <div className="flex flex-col gap-3">
      <ul aria-label={text.results} aria-busy={!data} className="flex flex-col gap-3">
        {(['seen', 'started', 'sent'] as const).map((step) => (
          <li key={step} className="grid gap-1.5">
            <span className="flex items-baseline justify-between gap-3">
              {text[step]} <b className="font-semibold">{data ? number(data[step]) : ''}</b>
            </span>
            <span aria-hidden className="h-2 rounded-[2px] bg-surface-strong">
              <span
                className={cx(
                  'block h-full rounded-[2px]',
                  !!data?.[step] && 'min-w-0.5',
                  step === 'sent' ? 'bg-link' : 'bg-bar',
                )}
                style={{ width: `${(100 * (data?.[step] ?? 0)) / top}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
      <p className="text-small text-text-muted">{text.resultsHint}</p>
      {!!data?.spam && (
        <p className="rounded-card bg-surface-strong p-3 text-small">
          {text.spam(data.spam, number(data.spam))}{' '}
          {may('entries.view') && (
            <TextLink to={`/forms/${id}/entries?tab=spam`}>{text.look}</TextLink>
          )}
        </p>
      )}
    </div>
  )
}
