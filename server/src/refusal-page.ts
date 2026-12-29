import type { Request } from 'express';

const words = {
  en: {
    title: 'You cannot open Vocator from here',
    text: 'Only some IP addresses may open this Vocator. Yours is not one of them.',
    address: 'Your IP address:',
    help: 'Do you need to be here? Ask an administrator to add this address.',
  },
  nl: {
    title: 'Je kunt Vocator hier niet openen',
    text: 'Deze Vocator is alleen te openen vanaf bepaalde IP-adressen. Dat van jou hoort daar niet bij.',
    address: 'Je IP-adres:',
    help: 'Moet je hier wel bij kunnen? Vraag een beheerder om dit adres toe te voegen.',
  },
};

/**
 * What someone sees whose address is not on the list. It says the same to everyone, with or without
 * an account. The screens themselves are also closed, so this page needs nothing of them.
 */
export function refusalPage(request: Request) {
  const language = request.acceptsLanguages('en', 'nl') === 'nl' ? 'nl' : 'en';
  const text = words[language];
  // Light or dark, as this browser chose before.
  const mode = request.headers.cookie?.match(/(?:^|; )vocator-mode=(light|dark)(?:;|$)/)?.[1];
  return `<!doctype html>
<html lang="${language}"${mode ? ` data-mode="${mode}"` : ''}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${text.title} | Vocator</title>
    <link rel="icon" href="/assets/favicon.svg" />
    <link rel="stylesheet" href="/assets/refusal.css" />
  </head>
  <body>
    <header><img src="/assets/logo.svg" alt="Vocator" /></header>
    <main>
      <h1>${text.title}</h1>
      <p>${text.text}</p>
      <p>${text.address} <strong><bdi dir="ltr">${request.ip ?? ''}</bdi></strong></p>
      <p>${text.help}</p>
    </main>
  </body>
</html>
`;
}
