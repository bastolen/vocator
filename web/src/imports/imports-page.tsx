import { api, useApi, useUser } from '@vocator/plugin-kit/screen'
import {
  Button,
  Content,
  FileField,
  FormErrors,
  List,
  ListItem,
  Page,
  Row,
  Section,
  Stack,
  Steps,
  useLanguage,
  useWords,
} from '@vocator/ui-kit'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { contactWords } from '../contacts/words.ts'
import { useImportSources } from '../plugin-parts.tsx'
import { useTask } from '../use-task.ts'
import { useWhen } from '../when.ts'
import type { ImportInList } from './use-imports.ts'
import { importWords } from './words.ts'

/** The first step of an import, and the ones from before. */
export function ImportsPage() {
  const text = useWords(importWords)
  const contacts = useWords(contactWords)
  const { number } = useLanguage()
  const when = useWhen()
  const navigate = useNavigate()
  const { may } = useUser()
  const answer = useApi<{ imports: ImportInList[] }>('/imports')
  const sources = useImportSources().filter(({ permission }) => !permission || may(permission))
  const [source, setSource] = useState<string>()
  const { busy, run, problem } = useTask()

  const begin = (send: () => Promise<{ id: string }>) =>
    run(async () => {
      const { id } = await send()
      navigate(`/contacts/import/${id}`)
    })
  const sendFile = (file: File) => {
    setSource(undefined)
    void begin(() =>
      api('/imports', {
        ...{ method: 'POST', body: file },
        headers: { 'Content-Type': 'text/csv', 'X-File-Name': encodeURIComponent(file.name) },
      }),
    )
  }

  const imports = answer.data?.imports ?? []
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
            progress={busy && !source ? 1 : undefined}
            onFile={sendFile}
          />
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
        <Content {...answer}>
          {() =>
            imports.length > 0 && (
              <Section title={text.earlier}>
                <List>
                  {imports.map(({ id, name, userName, status, result, createdAt }) => {
                    const count = (result?.added ?? 0) + (result?.updated ?? 0)
                    return (
                      <ListItem
                        key={id}
                        to={`/contacts/import/${id}`}
                        title={name}
                        detail={text.by(when.moment(createdAt), `\u2068${userName}\u2069`)}
                        after={
                          status === 'done'
                            ? contacts.count(count, number(count))
                            : text.status[status]
                        }
                      />
                    )
                  })}
                </List>
              </Section>
            )
          }
        </Content>
      </Stack>
    </Page>
  )
}
