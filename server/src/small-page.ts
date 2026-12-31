import type { Request } from 'express';

export const languageOf = (request: Request) =>
  request.acceptsLanguages('en', 'nl') === 'nl' ? 'nl' : 'en';

const pages = {
  en: {
    gone: ['This email is not here', 'It may be deleted, or the link is not complete.'],
    'no-link': [
      'This link does not work',
      'The email may be deleted, or the link is not complete.',
    ],
    broken: [
      'This page does not work right now',
      'This is not because of you. Try again in a few minutes.',
    ],
    example: ['This is an example', 'In a real email, this link opens that email in the browser.'],
  },
  nl: {
    gone: ['Deze e-mail is er niet', 'Misschien is hij verwijderd, of de link is niet compleet.'],
    'no-link': [
      'Deze link werkt niet',
      'Misschien is de e-mail verwijderd, of de link is niet compleet.',
    ],
    broken: [
      'Deze pagina werkt nu even niet',
      'Dit ligt niet aan jou. Probeer het over een paar minuten opnieuw.',
    ],
    example: [
      'Dit is een voorbeeld',
      'In een echte e-mail opent deze link die e-mail in de browser.',
    ],
  },
};

/** A page without a theme, for when there is nothing to show. */
export function drawPage(language: 'en' | 'nl', which: keyof (typeof pages)['en']) {
  const [title, text] = pages[language][which];
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
:root { color-scheme: light dark }
body { margin: 0; padding: 15vh 24px; font: 16px/1.5 system-ui, sans-serif; text-align: center }
h1 { margin: 0 0 8px; font-size: 24px }
p { margin: 0 }
</style>
</head>
<body><main><h1>${title}</h1><p>${text}</p></main></body>
</html>
`;
}
