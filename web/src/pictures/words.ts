const en = {
  hint: 'JPEG, PNG, GIF or WebP, up to 10 MB.',
  fromList: 'Choose from your pictures',
  replace: 'Replace',
  remove: 'Remove',
  alt: 'Alt text (optional)',
  altHint: 'Say what someone misses who cannot see it.',
  linkedAltHint: 'Say where the link goes, for someone who cannot see the picture.',
  notShown: 'This picture cannot be shown',
  notShownText: 'Someone may have deleted it. Choose another one, or restore it from the bin.',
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

  edit: 'Edit',
};

const nl: typeof en = {
  hint: 'JPEG, PNG, GIF of WebP, tot 10 MB.',
  fromList: 'Kies uit je afbeeldingen',
  replace: 'Vervangen',
  remove: 'Weghalen',
  alt: 'Alt-tekst (optioneel)',
  altHint: 'Beschrijf wat iemand mist die de afbeelding niet ziet.',
  linkedAltHint: 'Zeg waar de link naartoe gaat, voor wie de afbeelding niet ziet.',
  notShown: 'Deze afbeelding kan niet worden getoond',
  notShownText:
    'Misschien heeft iemand de afbeelding verwijderd. Kies een andere, of zet deze terug uit de prullenbak.',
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
};

export const pictureWords = { en, nl };
