const en = {
  intro: 'Write an email once, and publish a new version when something changes.',
  newEmail: 'New email',
  makeEmail: 'Make email',
  name: 'Name',
  nameHint: 'Only people who work in this Vocator see it.',
  nameEmpty: 'Give the email a name.',
  noEmails: 'No emails yet',
  noEmailsText: 'You will see your emails here.',
  state: 'State',
  lastChanged: 'Last changed',
  by: (moment: string, name: string) => `${moment}, by ${name}`,
  copy: 'Make a copy',
  copyOf: (name: string) => `Copy of ${name}`,
  copied: (name: string) => `${name} is ready to change`,
  deleteEmail: 'Delete email',
  deleteText: 'The draft and every version go away. This cannot be undone.',

  // The draft and its versions
  notPublished: 'Not published yet',
  isPublished: (number: string) => `Version ${number} is published`,
  changedSince: (number: string) => `Changed since version ${number}`,

  // Saving
  saved: 'The draft is saved',
  saving: 'Saving the draft',
  notSaved: 'The draft is not saved.',
  noConnection: 'Vocator cannot be reached. We keep trying, so leave this page open.',
  otherChange: 'This draft was changed somewhere else.',
  changedByOther: (name: string) =>
    `${name} changed it while you were writing. Your last changes are not saved. Which one do you want to keep?`,
  changedByYou:
    'You changed it in another tab or on another device. The last changes here are not saved. Which one do you want to keep?',
  someone: 'Someone',
  keepMine: 'Keep what is here',
  takeTheirs: 'Use the other one',
  leftUnsaved: (name: string) => `Your last changes to ${name} are not saved`,
  goBack: 'Go back to it',

  // Writing
  subject: 'Subject',
  previewLine: 'Preview text',
  previewLineHint: 'The inbox shows it after the subject.',
}

const nl: typeof en = {
  intro: 'Schrijf een e-mail één keer, en publiceer een nieuwe versie als er iets verandert.',
  newEmail: 'Nieuwe e-mail',
  makeEmail: 'E-mail maken',
  name: 'Naam',
  nameHint: 'Alleen mensen die in deze Vocator werken zien deze naam.',
  nameEmpty: 'Geef de e-mail een naam.',
  noEmails: 'Nog geen e-mails',
  noEmailsText: 'Je ziet je e-mails hier.',
  state: 'Status',
  lastChanged: 'Laatst gewijzigd',
  by: (moment, name) => `${moment}, door ${name}`,
  copy: 'Kopie maken',
  copyOf: (name) => `Kopie van ${name}`,
  copied: (name) => `Je kunt ${name} nu wijzigen`,
  deleteEmail: 'E-mail verwijderen',
  deleteText: 'Het concept en alle versies verdwijnen. Je kunt dit niet ongedaan maken.',

  notPublished: 'Nog niet gepubliceerd',
  isPublished: (number) => `Versie ${number} is gepubliceerd`,
  changedSince: (number) => `Gewijzigd sinds versie ${number}`,

  saved: 'Het concept is opgeslagen',
  saving: 'Het concept wordt opgeslagen',
  notSaved: 'Het concept is niet opgeslagen.',
  noConnection:
    'Vocator is niet bereikbaar. We blijven het proberen, dus laat deze pagina open staan.',
  otherChange: 'Dit concept is ergens anders gewijzigd.',
  changedByOther: (name) =>
    `${name} heeft het gewijzigd terwijl jij aan het schrijven was. Jouw laatste wijzigingen zijn niet opgeslagen. Wat wil je houden?`,
  changedByYou:
    'Je hebt het gewijzigd in een ander tabblad of op een ander apparaat. De laatste wijzigingen hier zijn niet opgeslagen. Wat wil je houden?',
  someone: 'Iemand',
  keepMine: 'Houden wat hier staat',
  takeTheirs: 'De andere gebruiken',
  leftUnsaved: (name) => `Je laatste wijzigingen in ${name} zijn niet opgeslagen`,
  goBack: 'Ga terug',

  subject: 'Onderwerp',
  previewLine: 'Voorbeeldtekst',
  previewLineHint: 'De inbox toont deze tekst na het onderwerp.',
}

export const emailWords = { en, nl }
