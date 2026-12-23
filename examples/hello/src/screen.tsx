import { api, useUser } from '@vocator/plugin-kit/screen'
import { Button, Field, Form, Page, useWords } from '@vocator/ui-kit'
import { useState } from 'react'

const words = {
  en: {
    title: 'Hello',
    name: 'Who do you want to greet?',
    say: 'Say hello',
    hello: (from: string, to: string, count: number) =>
      `${from} says hello to ${to}. That makes ${count} in total.`,
  },
  nl: {
    title: 'Hallo',
    name: 'Wie wil je groeten?',
    say: 'Zeg hallo',
    hello: (from: string, to: string, count: number) =>
      `${from} zegt hallo tegen ${to}. Dat zijn er ${count} in totaal.`,
  },
}

interface Greeting {
  from: string
  to: string
  count: number
}

export default function HelloScreen() {
  const text = useWords(words)
  const user = useUser()
  const [name, setName] = useState(user.name)
  const [greeting, setGreeting] = useState<Greeting>()

  async function greet() {
    setGreeting(await api<Greeting>('/plugins/hello/greetings', { json: { name } }))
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
      <p role="status">{greeting && text.hello(greeting.from, greeting.to, greeting.count)}</p>
    </Page>
  )
}
