const en = {
  hint: 'JPEG, PNG, GIF or WebP, up to 10 MB.',
  fromList: 'Choose from your pictures',
  replace: 'Replace',
  remove: 'Remove',
  alt: 'Alt text',
  altHint: 'Say what someone misses who cannot see it.',
  linkedAltHint: 'Say where the link goes, for someone who cannot see the picture.',
  decorative: 'Decorative',
  decorativeHint: 'It is only decoration, or the text next to it says the same.',
  notShown: 'This picture cannot be shown',
  notShownText: 'Someone may have deleted it. Choose another one, or try again.',
  tryAgain: 'Try again',

  // Choosing one
  choose: 'Choose a picture',
  upload: 'Upload a picture',
  search: 'Search by name',
  pictures: 'Pictures',
  none: 'No pictures yet',
  noneText: 'Upload the first one above.',
  noneMayNot: 'Someone who may edit emails, forms or landing pages can add them.',
  notFound: 'Nothing found',
  notFoundText: 'Try another name.',
  use: 'Use picture',
  added: (name: string) => `${name} is added and selected.`,
  size: (width: string, height: string) => `${width} × ${height} px`,

  // Changing and deleting one
  edit: 'Edit',
  editPicture: 'Edit picture',
  nameHint: 'Only people who work in this Vocator see it.',
  nameEmpty: 'Give the picture a name.',
  startAltHint:
    'A new place in an email starts with this. Emails that already have the picture keep their own.',
  deletePicture: 'Delete picture',
  deleteText: 'Emails that you sent or copied to somewhere else cannot show it any more.',
  inDrafts: (names: string) => `These drafts then need another picture: ${names}.`,
  inTemplates: (names: string) =>
    `An email that starts from one of these templates then needs another picture: ${names}.`,
  inPatterns: (names: string) => `These patterns then need another picture: ${names}.`,
  inForms: (names: string) => `These forms then need another picture: ${names}.`,
  inPages: (names: string) => `These landing pages then need another picture: ${names}.`,
  syncedPattern: (name: string) => `the synced pattern ${name}`,
  form: (name: string) => `the form ${name}`,
  page: (name: string) => `the landing page ${name}`,
  noUndo: 'This cannot be undone.',
  cannotDelete: (name: string) => `${name} cannot be deleted`,
  inVersions:
    'What is published keeps its pictures. You can delete this one after deleting these emails, and after publishing these patterns, forms and landing pages without it:',
  versions: (numbers: string, count: number) =>
    count === 1 ? `version ${numbers}` : `versions ${numbers}`,
}

const nl: typeof en = {
  hint: 'JPEG, PNG, GIF of WebP, tot 10 MB.',
  fromList: 'Kies uit je afbeeldingen',
  replace: 'Vervangen',
  remove: 'Weghalen',
  alt: 'Alt-tekst',
  altHint: 'Beschrijf wat iemand mist die de afbeelding niet ziet.',
  linkedAltHint: 'Zeg waar de link naartoe gaat, voor wie de afbeelding niet ziet.',
  decorative: 'Decoratief',
  decorativeHint: 'De afbeelding is alleen versiering, of de tekst ernaast zegt hetzelfde.',
  notShown: 'Deze afbeelding kan niet worden getoond',
  notShownText:
    'Misschien heeft iemand de afbeelding verwijderd. Kies een andere, of probeer het opnieuw.',
  tryAgain: 'Opnieuw proberen',

  choose: 'Kies een afbeelding',
  upload: 'Afbeelding uploaden',
  search: 'Zoeken op naam',
  pictures: 'Afbeeldingen',
  none: 'Nog geen afbeeldingen',
  noneText: 'Upload hierboven de eerste.',
  noneMayNot: 'Iemand die e-mails, formulieren of landingspagina’s mag bewerken kan ze toevoegen.',
  notFound: 'Niets gevonden',
  notFoundText: 'Probeer een andere naam.',
  use: 'Afbeelding gebruiken',
  added: (name) => `${name} is toegevoegd en geselecteerd.`,
  size: (width, height) => `${width} × ${height} px`,

  edit: 'Bewerken',
  editPicture: 'Afbeelding bewerken',
  nameHint: 'Alleen mensen die in deze Vocator werken zien deze naam.',
  nameEmpty: 'Geef de afbeelding een naam.',
  startAltHint:
    'Een nieuwe plek in een e-mail begint hiermee. E-mails die de afbeelding al hebben, houden hun eigen tekst.',
  deletePicture: 'Afbeelding verwijderen',
  deleteText:
    'E-mails die je hebt verstuurd of ergens anders hebt geplakt, kunnen de afbeelding dan niet meer tonen.',
  inDrafts: (names) => `Deze concepten hebben dan een andere afbeelding nodig: ${names}.`,
  inTemplates: (names) =>
    `Een e-mail die met een van deze templates begint, heeft dan een andere afbeelding nodig: ${names}.`,
  inPatterns: (names) => `Deze patronen hebben dan een andere afbeelding nodig: ${names}.`,
  inForms: (names) => `Deze formulieren hebben dan een andere afbeelding nodig: ${names}.`,
  inPages: (names) =>
    `Deze landingspagina’s hebben dan een andere afbeelding nodig: ${names}.`,
  syncedPattern: (name) => `het gesynchroniseerde patroon ${name}`,
  form: (name) => `het formulier ${name}`,
  page: (name) => `de landingspagina ${name}`,
  noUndo: 'Je kunt dit niet ongedaan maken.',
  cannotDelete: (name) => `${name} kan niet worden verwijderd`,
  inVersions:
    'Wat gepubliceerd is, houdt zijn afbeeldingen. Je kunt deze pas verwijderen als deze e-mails verwijderd zijn, en deze patronen, formulieren en landingspagina’s zonder de afbeelding zijn gepubliceerd:',
  versions: (numbers, count) => (count === 1 ? `versie ${numbers}` : `versies ${numbers}`),
}

export const pictureWords = { en, nl }
