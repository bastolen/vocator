import { FileCsvIcon } from '@phosphor-icons/react'
import { api, useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  Content,
  Empty,
  FileField,
  FormErrors,
  Page,
  Pages,
  Row,
  Section,
  Stack,
  Steps,
  Table,
  TextLink,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { useImportSources } from '../plugin-parts.tsx'
import { useTask } from '../use-task.ts'
import { useWhen } from '../when.ts'
import { words } from '../words.ts'
import { sendFile } from './send-file.ts'
import { isWorking, type ImportInList } from './use-imports.ts'
import { importWords } from './words.ts'

/** The first step of an import, and the ones from before. */
export function ImportsPage() {
  const text = useWords(importWords)
  const own = useWords(words)
  const { number, locale } = useLanguage()
  const when = useWhen()
  const navigate = useNavigate()
  const { may } = useUser()
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('page')) || 1)
  const answer = useApi<{ imports: ImportInList[]; total: number; pageSize: number }>(
    `/imports?page=${page}`,
  )
  const sources = useImportSources().filter(({ permission }) => !permission || may(permission))
  const [source, setSource] = useState<string>()
  const [progress, setProgress] = useState<number>()
  const { busy, run, problem } = useTask()

  // Someone who leaves this page does not want the file any more.
  const sending = useRef<AbortController>(undefined)
  useEffect(() => () => sending.current?.abort(), [])
  useEffect(() => {
    if (progress === undefined) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [progress === undefined])

  const { data, reload } = answer
  const isBusy = data?.imports.some(isWorking)
  useEffect(() => {
    if (!isBusy) return
    const timer = setTimeout(reload, 3000)
    return () => clearTimeout(timer)
  }, [data, reload])

  const begin = (send: () => Promise<{ id: string }>) =>
    run(async () => {
      const { id } = await send()
      navigate(`/contacts/import/${id}`)
    })
  async function choose(file: File) {
    setSource(undefined)
    setProgress(0)
    sending.current = new AbortController()
    const { signal } = sending.current
    await begin(() => sendFile(file, { signal, onProgress: setProgress }))
    setProgress(undefined)
  }

  function resultOf({ status, result, total, done, waiting }: ImportInList) {
    if (waiting) return own.waiting
    if (status === 'done') {
      const { added, updated, skipped } = result!
      return text.resultShort(number(added), number(updated), number(skipped))
    }
    const part = total ? done / total : 0
    const shown = new Intl.NumberFormat(locale, { style: 'percent' }).format(part)
    return status === 'running' ? `${text.status.running}, ${shown}` : text.status[status]
  }

  return (
    <Page title={text.title} intro={text.intro} back="/contacts">
      <Stack gap="large" className="max-w-[760px]">
        <Steps label={text.title} steps={text.steps} current={0} />
        <Stack>
          {problem && <FormErrors errors={[{ field: 'file', text: problem }]} />}
          <FileField
            label={text.file}
            hint={text.fileHint}
            accept=".csv,.txt,.tsv,text/csv"
            progress={progress}
            onFile={(file) => void choose(file)}
          />
          {progress !== undefined && <p className="text-text-muted">{text.keepOpen}</p>}
          {sources.length > 0 && (
            <Row>
              <span className="text-text-muted">{text.from}</span>
              {sources.map(({ id, title, pluginName }) => (
                <Button
                  key={id}
                  kind="second"
                  busy={busy && source === id}
                  onClick={() => {
                    setSource(id)
                    void begin(() => api('/imports/source', { json: { source: id } }))
                  }}
                >
                  {text.fromPlugin(title, pluginName)}
                </Button>
              ))}
            </Row>
          )}
        </Stack>
        <Section title={text.earlier}>
          <Content {...answer}>
            {({ imports, total, pageSize }) => (
              <Stack>
                <Table
                  label={text.earlier}
                  rows={imports}
                  rowId={({ id }) => id}
                  rowLabel={({ name }) => name}
                  empty={
                    <Empty icon={FileCsvIcon} title={text.noneYet}>
                      {text.noneYetText}
                    </Empty>
                  }
                  columns={[
                    {
                      ...{ id: 'name', title: text.file, width: '45%' },
                      cell: ({ id, name, createdAt, userName }) => (
                        <span className="block min-w-44 wrap-anywhere">
                          <TextLink alone to={`/contacts/import/${id}`}>
                            <bdi>{name}</bdi>
                          </TextLink>
                          <span className="block text-small text-text-muted">
                            {text.by(when.moment(createdAt), `\u2068${userName}\u2069`)}
                          </span>
                        </span>
                      ),
                    },
                    {
                      ...{ id: 'lines', title: text.lines, width: '17%' },
                      cell: ({ lines }) => number(lines),
                    },
                    { id: 'result', title: text.result, cell: resultOf },
                  ]}
                />
                {total > pageSize && (
                  <Pages
                    {...{ page, pageSize, total }}
                    onPage={(page) => setParams(page > 1 ? { page: String(page) } : {})}
                  />
                )}
              </Stack>
            )}
          </Content>
        </Section>
      </Stack>
    </Page>
  )
}
