export interface Words {
  hello: (name: string) => string
  noButton: string
  password: {
    subject: string
    title: string
    text: (hours: number) => string
    button: string
    surprise: string
  }
  invitation: {
    subject: (from: string) => string
    title: string
    text: (from: string, organisation?: string) => string
    next: string
    button: string
    surprise: string
  }
}

const en: Words = {
  hello: (name) => `Hello ${name},`,
  noButton: 'Does the button not work? Open this link in your browser:',
  password: {
    subject: 'Choose a new password for Vocator',
    title: 'Choose a new password',
    text: (hours) =>
      `You can choose a new password for Vocator with the link in this email. It works once, within ${hours === 1 ? 'an hour' : `${hours} hours`}.`,
    button: 'Choose a new password',
    surprise:
      'Did you not ask for this? Then you can ignore this email. Your password stays the same.',
  },
  invitation: {
    subject: (from) => `${from} invited you to Vocator`,
    title: 'You are invited',
    text: (from, organisation) =>
      `${from} invited you to ${organisation ? `the Vocator of ${organisation}` : 'Vocator'}.`,
    next: 'Choose a password to start. The link works once, within 48 hours.',
    button: 'Choose your password',
    surprise: 'Do you not know who sent this? Then you can ignore this email.',
  },
}

const nl: Words = {
  hello: (name) => `Hallo ${name},`,
  noButton: 'Werkt de knop niet? Open dan deze link in je browser:',
  password: {
    subject: 'Kies een nieuw wachtwoord voor Vocator',
    title: 'Kies een nieuw wachtwoord',
    text: (hours) =>
      `Met de link in deze e-mail kies je een nieuw wachtwoord voor Vocator. De link werkt één keer, binnen ${hours === 1 ? 'een' : hours} uur.`,
    button: 'Kies een nieuw wachtwoord',
    surprise:
      'Heb je hier niet om gevraagd? Dan kun je deze e-mail negeren. Je wachtwoord blijft hetzelfde.',
  },
  invitation: {
    subject: (from) => `${from} nodigt je uit voor Vocator`,
    title: 'Je bent uitgenodigd',
    text: (from, organisation) =>
      `${from} nodigt je uit voor ${organisation ? `de Vocator van ${organisation}` : 'Vocator'}.`,
    next: 'Kies een wachtwoord om te beginnen. De link werkt één keer, binnen 48 uur.',
    button: 'Kies je wachtwoord',
    surprise: 'Weet je niet van wie dit komt? Dan kun je deze e-mail negeren.',
  },
}

export const words: Record<string, Words> = { en, nl }
