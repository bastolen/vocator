import { api } from '@vocator/plugin-kit/screen'
import { Button, Field, Form, Page, useLanguage, useWords } from '@vocator/ui-kit'
import { useState } from 'react'

const words = {
  en: {
    title: 'Hello',
    name: 'Your name',
    say: 'Say hello',
    hello: (name: string, time: string) => `Hello ${name}. The database clock says ${time}.`,
  },
  nl: {
    title: 'Hallo',
    name: 'Je naam',
    say: 'Zeg hallo',
    hello: (name: string, time: string) => `Hallo ${name}. De klok van de database zegt ${time}.`,
  },
}

interface Greeting {
  name: string
  databaseTime: string
}

export default function HelloScreen() {
  const text = useWords(words)
  const { date } = useLanguage()
  const [name, setName] = useState('')
  const [greeting, setGreeting] = useState<Greeting>()

  async function greet() {
    setGreeting(await api<Greeting>(`/plugins/hello/greeting?name=${encodeURIComponent(name)}`))
  }

  return (
    <Page title={text.title}>
      <Form action={greet}>
        <Field
          label={text.name}
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
        />
        <Button>{text.say}</Button>
      </Form>
      <p role="status">
        {greeting &&
          text.hello(greeting.name, date(greeting.databaseTime, { timeStyle: 'medium' }))}
      </p>
    </Page>
  )
}
