const en = {
  titles: {
    color: 'Color',
    typography: 'Typography',
  },
  advanced: 'Advanced',
  options: {
    color: 'Text color',
    linkColor: 'Link color',
    background: 'Background',
    containerBackground: 'Background behind the button',
    font: 'Font',
    fontSize: 'Font size',
    lineHeight: 'Line height',
    letterSpacing: 'Letter spacing',
    bold: 'Bold',
    italic: 'Italic',
    underline: 'Underline',
    uppercase: 'Uppercase',
    align: 'Text align',
  },
  aligns: { left: 'Align left', center: 'Align center', right: 'Align right' },
  buttonColor: 'Button color',
  from: {
    email: 'From the email',
    columns: 'From the columns',
    column: 'From the column',
  },
  between: (least: string, most: string) => `Choose a number from ${least} to ${most}.`,
  hardToRead: 'This text is hard to read on its background.',
}

const nl: typeof en = {
  titles: {
    color: 'Kleur',
    typography: 'Typografie',
  },
  advanced: 'Geavanceerd',
  options: {
    color: 'Tekstkleur',
    linkColor: 'Linkkleur',
    background: 'Achtergrond',
    containerBackground: 'Achtergrond achter de knop',
    font: 'Lettertype',
    fontSize: 'Lettergrootte',
    lineHeight: 'Regelhoogte',
    letterSpacing: 'Letterafstand',
    bold: 'Vet',
    italic: 'Cursief',
    underline: 'Onderstrepen',
    uppercase: 'Hoofdletters',
    align: 'Tekst uitlijnen',
  },
  aligns: { left: 'Links uitlijnen', center: 'Centreren', right: 'Rechts uitlijnen' },
  buttonColor: 'Knopkleur',
  from: {
    email: 'Van de e-mail',
    columns: 'Van de kolommen',
    column: 'Van de kolom',
  },
  between: (least, most) => `Kies een getal van ${least} tot en met ${most}.`,
  hardToRead: 'Deze tekst is slecht te lezen op de achtergrond.',
}

export const styleWords = { en, nl }
