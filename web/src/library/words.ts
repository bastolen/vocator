import { plural } from '@vocator/ui-kit';

const en = {
  title: 'Library',
  count: (count: number, shown: string) =>
    plural('en', count, { one: `${shown} file`, other: `${shown} files` }),
  found: (count: number, shown: string) =>
    plural('en', count, { one: `${shown} file found`, other: `${shown} files found` }),
  search: 'Search by name or address',
  kind: 'Kind',
  kinds: { all: 'All kinds', picture: 'Pictures', pdf: 'PDFs' },
  picture: 'Picture',
  none: 'No files yet',
  noneText: 'Upload pictures and PDFs for your emails, forms and landing pages.',
  noneMayNot: 'Someone who may edit emails, forms or landing pages can add them.',
  notFound: 'Nothing found',
  notFoundText: 'Try another name, or choose another kind.',

  // The list
  name: 'Name',
  address: 'Address',
  size: 'Size',
  added: 'Added',
  hidden: 'Hidden address',
  newTab: 'opens in a new tab',
  notHere: 'This file is not here',
  notHereText: 'Someone may have deleted it. Look in the bin to restore it.',

  // Uploading
  upload: 'Upload',
  uploadFile: 'Upload a file',
  choose: 'Picture or PDF',
  hint: 'JPEG, PNG, GIF or WebP up to 10 MB, or a PDF up to 20 MB.',
  uploaded: (name: string) => `${name} is added`,

  // Changing
  edit: 'Edit',
  editTitle: 'Edit file',
  nameHint: 'Only people who work in this Vocator see it. The address stays the same.',
  nameEmpty: 'Give the file a name.',
  alt: 'Alt text (optional)',
  altHint:
    'Say what someone misses who cannot see the picture. New places start with this. Where it is already used, the text stays as it is.',
  noAlt: 'No alt text',
  saved: (name: string) => `${name} is saved`,
  copyAddress: 'Copy address',
  copied: 'Address copied',
  copyYourself: 'Copy this address',

  // Where it is used
  uses: 'Where it is used',
  noUses: 'Nothing in Vocator uses it.',
  hiddenUses: (count: number, shown: string) =>
    plural('en', count, {
      one: `And ${shown} more place that you may not see.`,
      other: `And ${shown} more places that you may not see.`,
    }),
  email: 'Email',
  draft: 'Draft of an email',
  template: 'Template',
  pattern: 'Pattern',
  form: 'Form',
  page: 'Landing page',
  campaign: 'Campaign',
  published: 'published',
  older: 'in an older version',
  inBin: 'in the bin',
  sentTo: (count: number, shown: string) =>
    plural('en', count, { one: `sent to ${shown} person`, other: `sent to ${shown} people` }),

  // Hiding the address
  hide: 'Hide address',
  show: 'Show address',
  hideTitle: (name: string) => `Hide the address of ${name}?`,
  showTitle: (name: string) => `Show the address of ${name}?`,
  hideText:
    'The file gets a long random address, and search engines hear that they should not list it. This is not a lock: everybody who gets the link can open the file and pass it on.',
  showText:
    'The file gets an address with its name in it, and search engines may list it if they find it.',
  switchText:
    'The old address stops working right away. Vocator puts the new one in your drafts and in what is published, but not in emails that people already got. There, the file is gone.',
  sentAlready: (count: number, shown: string) =>
    plural('en', count, {
      one: `${shown} person already got an email with the old address.`,
      other: `People got ${shown} emails with the old address.`,
    }),
  isHidden: (name: string) => `The address of ${name} is hidden`,
  isShown: (name: string) => `The address of ${name} has its name again`,
  hiddenNote: (name: string) => `New address of ${name}`,

  // Deleting
  deleteFile: 'Delete file',
  deleteUsed:
    'These places then miss it, also in emails that people already got. If you upload another file of the same type that gets this address, they show that one.',
  deleteText: 'You can restore it from the bin for 30 days.',

  // In a link
  pickPdf: 'PDF from the library',
  pickPdfNone: 'Choose a PDF',
};

const nl: typeof en = {
  title: 'Bibliotheek',
  count: (count, shown) =>
    plural('nl', count, { one: `${shown} bestand`, other: `${shown} bestanden` }),
  found: (count, shown) =>
    plural('nl', count, {
      one: `${shown} bestand gevonden`,
      other: `${shown} bestanden gevonden`,
    }),
  search: 'Zoeken op naam of adres',
  kind: 'Soort',
  kinds: { all: 'Alle soorten', picture: 'Afbeeldingen', pdf: 'Pdf’s' },
  picture: 'Afbeelding',
  none: 'Nog geen bestanden',
  noneText: 'Upload afbeeldingen en pdf’s voor je e-mails, formulieren en landingspagina’s.',
  noneMayNot: 'Iemand die e-mails, formulieren of landingspagina’s mag bewerken kan ze toevoegen.',
  notFound: 'Niets gevonden',
  notFoundText: 'Probeer een andere naam, of kies een andere soort.',

  name: 'Naam',
  address: 'Adres',
  size: 'Grootte',
  added: 'Toegevoegd',
  hidden: 'Verborgen adres',
  newTab: 'opent in een nieuw tabblad',
  notHere: 'Dit bestand is hier niet',
  notHereText:
    'Misschien heeft iemand het verwijderd. Kijk in de prullenbak om het terug te zetten.',

  upload: 'Uploaden',
  uploadFile: 'Bestand uploaden',
  choose: 'Afbeelding of pdf',
  hint: 'JPEG, PNG, GIF of WebP tot 10 MB, of een pdf tot 20 MB.',
  uploaded: (name) => `${name} is toegevoegd`,

  edit: 'Bewerken',
  editTitle: 'Bestand bewerken',
  nameHint: 'Alleen mensen die in deze Vocator werken zien deze naam. Het adres blijft hetzelfde.',
  nameEmpty: 'Geef het bestand een naam.',
  alt: 'Alt-tekst (optioneel)',
  altHint:
    'Beschrijf wat iemand mist die de afbeelding niet ziet. Nieuwe plekken beginnen hiermee. Waar de afbeelding al staat, blijft de tekst zoals die is.',
  noAlt: 'Geen alt-tekst',
  saved: (name) => `${name} is opgeslagen`,
  copyAddress: 'Adres kopiëren',
  copied: 'Adres gekopieerd',
  copyYourself: 'Kopieer dit adres',

  uses: 'Waar het wordt gebruikt',
  noUses: 'Niets in Vocator gebruikt het.',
  hiddenUses: (count, shown) =>
    plural('nl', count, {
      one: `En nog ${shown} plek die jij niet mag zien.`,
      other: `En nog ${shown} plekken die jij niet mag zien.`,
    }),
  email: 'E-mail',
  draft: 'Concept van een e-mail',
  template: 'Template',
  pattern: 'Patroon',
  form: 'Formulier',
  page: 'Landingspagina',
  campaign: 'Campagne',
  published: 'gepubliceerd',
  older: 'in een oudere versie',
  inBin: 'in de prullenbak',
  sentTo: (count, shown) =>
    plural('nl', count, {
      one: `verstuurd naar ${shown} persoon`,
      other: `verstuurd naar ${shown} mensen`,
    }),

  hide: 'Adres verbergen',
  show: 'Adres tonen',
  hideTitle: (name) => `Het adres van ${name} verbergen?`,
  showTitle: (name) => `Het adres van ${name} tonen?`,
  hideText:
    'Het bestand krijgt een lang willekeurig adres, en zoekmachines horen dat ze het niet moeten opnemen. Dit is geen slot: iedereen die de link krijgt, kan het bestand openen en de link doorgeven.',
  showText:
    'Het bestand krijgt een adres met de naam erin, en zoekmachines mogen het opnemen als ze het vinden.',
  switchText:
    'Het oude adres werkt meteen niet meer. Vocator zet het nieuwe in je concepten en in wat gepubliceerd is, maar niet in e-mails die mensen al kregen. Daar is het bestand dan weg.',
  sentAlready: (count, shown) =>
    plural('nl', count, {
      one: `${shown} persoon kreeg al een e-mail met het oude adres.`,
      other: `Mensen kregen al ${shown} e-mails met het oude adres.`,
    }),
  isHidden: (name) => `Het adres van ${name} is verborgen`,
  isShown: (name) => `Het adres van ${name} heeft weer een naam`,
  hiddenNote: (name) => `Nieuw adres van ${name}`,

  deleteFile: 'Bestand verwijderen',
  deleteUsed:
    'Op deze plekken ontbreekt het dan, ook in e-mails die mensen al kregen. Als je een ander bestand van hetzelfde type uploadt dat dit adres krijgt, tonen ze dat.',
  deleteText: 'Je kunt het 30 dagen lang terugzetten uit de prullenbak.',

  pickPdf: 'Pdf uit de bibliotheek',
  pickPdfNone: 'Kies een pdf',
};

export const libraryWords = { en, nl };
