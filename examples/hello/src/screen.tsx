import { api, Button, Field, Form, Page } from '@vocator/plugin-kit/screen'
import { useState } from 'react'

interface Greeting {
  message: string
  databaseTime: string
}

export default function HelloScreen() {
  const [name, setName] = useState('')
  const [greeting, setGreeting] = useState<Greeting>()

  async function greet() {
    setGreeting(await api<Greeting>(`/plugins/hello/greeting?name=${encodeURIComponent(name)}`))
  }

  return (
    <Page title="Hello">
      <Form action={greet}>
        <Field label="Your name" value={name} onChange={(event) => setName(event.target.value)} required />
        <Button>Say hello</Button>
      </Form>
      {greeting && (
        <p role="status">
          {greeting.message}. The database clock says{' '}
          {new Date(greeting.databaseTime).toLocaleTimeString()}.
        </p>
      )}
    </Page>
  )
}
