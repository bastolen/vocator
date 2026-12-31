const en = {
  tryAgain: 'Try again',
  toDashboard: 'Go to the dashboard',
  codeBefore: 'Does it keep happening? Give an administrator this code:',
  codeAfter: 'It is in the log of Vocator too.',

  screen: 'This screen stopped working',
  screenText: 'The rest of Vocator still works. Try again, or go on somewhere else.',
  plugin: (name: string) => `${name} stopped working`,
  pluginText:
    'The rest of Vocator still works. Try again, or ask the maker of this plugin for help.',

  everything: 'Vocator stopped working',
  everythingText: 'Loading it again usually helps.',
  loadAgain: 'Load again',

  away: 'Vocator cannot be reached',
  awayText: 'It may be busy with an update, or your connection is gone. Try again in a moment.',

  notHere: 'This page is not here',
  notHereText:
    'It may be deleted, or your role has no access to it. An administrator can tell you.',

  // An editor
  maybeGone: 'Your newest changes may be gone.',
  editors: {
    emails: {
      saves: 'Vocator saves an email while you work on it.',
      look: 'Open the email again to see what is there.',
      open: 'Open the email again',
    },
    patterns: {
      saves: 'Vocator saves a pattern while you work on it.',
      look: 'Open the pattern again to see what is there.',
      open: 'Open the pattern again',
    },
    forms: {
      saves: 'Vocator saves a form while you work on it.',
      look: 'Open the form again to see what is there.',
      open: 'Open the form again',
    },
    pages: {
      saves: 'Vocator saves a landing page while you work on it.',
      look: 'Open the landing page again to see what is there.',
      open: 'Open the landing page again',
    },
    campaigns: {
      saves: 'Vocator saves a campaign while you work on it.',
      look: 'Open the campaign again to see what is there.',
      open: 'Open the campaign again',
    },
  },
};

const nl: typeof en = {
  tryAgain: 'Opnieuw proberen',
  toDashboard: 'Naar het dashboard',
  codeBefore: 'Blijft het misgaan? Geef een beheerder deze code:',
  codeAfter: 'Die staat ook in het logboek van Vocator.',

  screen: 'Dit scherm werkt even niet',
  screenText: 'De rest van Vocator werkt nog. Probeer het opnieuw, of ga ergens anders verder.',
  plugin: (name) => `${name} werkt even niet`,
  pluginText:
    'De rest van Vocator werkt nog. Probeer het opnieuw, of vraag de maker van deze plugin om hulp.',

  everything: 'Vocator werkt even niet',
  everythingText: 'Opnieuw laden helpt meestal.',
  loadAgain: 'Opnieuw laden',

  away: 'Vocator is niet bereikbaar',
  awayText:
    'Misschien is er net een update bezig, of je verbinding is weg. Probeer het zo opnieuw.',

  notHere: 'Deze pagina is er niet',
  notHereText:
    'Misschien is die verwijderd, of heeft je rol er geen toegang toe. Een beheerder kan het je vertellen.',

  maybeGone: 'Je nieuwste wijzigingen zijn misschien weg.',
  editors: {
    emails: {
      saves: 'Vocator slaat een e-mail op terwijl je eraan werkt.',
      look: 'Open de e-mail opnieuw om te zien wat er staat.',
      open: 'E-mail opnieuw openen',
    },
    patterns: {
      saves: 'Vocator slaat een patroon op terwijl je eraan werkt.',
      look: 'Open het patroon opnieuw om te zien wat er staat.',
      open: 'Patroon opnieuw openen',
    },
    forms: {
      saves: 'Vocator slaat een formulier op terwijl je eraan werkt.',
      look: 'Open het formulier opnieuw om te zien wat er staat.',
      open: 'Formulier opnieuw openen',
    },
    pages: {
      saves: 'Vocator slaat een landingspagina op terwijl je eraan werkt.',
      look: 'Open de landingspagina opnieuw om te zien wat er staat.',
      open: 'Landingspagina opnieuw openen',
    },
    campaigns: {
      saves: 'Vocator slaat een campagne op terwijl je eraan werkt.',
      look: 'Open de campagne opnieuw om te zien wat er staat.',
      open: 'Campagne opnieuw openen',
    },
  },
};

export const errorWords = { en, nl };
