import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { emails } from './index.tsx'
import { dark, light, wine } from './theme.ts'
import { words } from './words.ts'

const link = 'https://vocator.example.com/auth/choose-password#abc'
const invited = { name: 'Ada', link, from: 'Bas', organisation: 'Atelier Noord' }

test.each(Object.keys(words))(
  'every email has its link and a plain text version in %s',
  async (language) => {
    const make = emails(language)
    for (const email of [
      await make.invitation(invited),
      await make.newPassword({ name: 'Ada', link, hours: 1 }),
    ]) {
      expect(email.html).toContain(`lang="${language}"`)
      expect(email.html).toContain(`href="${link}"`)
      expect(email.text.split(link)).toHaveLength(2)
      expect(email.text).toContain('Ada')
      expect(email.html).toContain(`cid:${email.attachments[0]!.cid}`)
    }
  },
)

test('a language without translations gets English', async () => {
  expect((await emails('fr-FR,fr;q=0.9').invitation(invited)).subject).toBe(
    'Bas invited you to Vocator',
  )
  expect((await emails().invitation(invited)).html).toContain('lang="en"')
})

test('a name cannot add anything to an email', async () => {
  const { html } = await emails().invitation({ ...invited, name: '<img src=x>' })
  expect(html).not.toContain('<img src=x>')
})

test('the colours are the ones from the style guide', () => {
  const guide = readFileSync(new URL('../../ui-kit/src/theme.css', import.meta.url), 'utf8')
  for (const colour of [wine, ...Object.values(light), ...Object.values(dark)]) {
    expect(guide).toContain(colour)
  }
})
