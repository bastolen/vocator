import { sure } from './sure.ts';

/** What changed about how someone signs in. */
export type SecurityEvent =
  | { kind: 'appOn' | 'appOff' | 'emailOn' | 'emailOff' | 'codesNew' | 'codeUsed' }
  | { kind: 'passkeyAdded' | 'passkeyRemoved'; name: string }
  /** `by` is the administrator who did it. Without one it was done on the server. */
  | { kind: 'reset'; by?: string }
  | { kind: 'passwordChanged' | 'wrongCodes' }
  /** `by` is who changed it, or who approved the request. */
  | { kind: 'emailChanged'; by: string; before: string; after: string }
  /** `by` is who declined the request. */
  | { kind: 'emailDeclined'; by: string; before: string; after: string };

type SecurityWords = {
  [Kind in SecurityEvent['kind']]: {
    subject: string;
    text: (event: Extract<SecurityEvent, { kind: Kind }>) => string;
  };
};

export interface Words {
  hello: (name: string) => string;
  noButton: string;
  password: {
    subject: string;
    title: string;
    text: (hours: number) => string;
    button: string;
    surprise: string;
  };
  invitation: {
    subject: (from: string) => string;
    title: string;
    text: (from: string) => string;
    next: string;
    button: string;
    surprise: string;
  };
  code: {
    subject: (code: string) => string;
    title: string;
    text: (minutes: number) => string;
    surprise: string;
  };
  test: { subject: string; text: string; next: string; surprise: string };
  emailRequest: {
    subject: (name: string) => string;
    title: string;
    text: (name: string, before: string, after: string) => string;
    next: string;
    button: string;
    surprise: (name: string) => string;
  };
  importEnd: {
    done: (file: string) => string;
    stopped: (file: string) => string;
    counts: (added: string, updated: string, skipped: string) => string;
    duplicates: (count: string) => string;
    goOn: string;
    button: string;
    surprise: string;
  };
  appEnds: {
    subject: (app: string) => string;
    text: (app: string, day: string) => string;
    next: string;
    button: string;
    surprise: string;
  };
  formSent: {
    subject: (form: string) => string;
    text: (form: string, when: string) => string;
    next: string;
    button: string;
    surprise: string;
  };
  campaignPaused: {
    subject: (campaign: string) => string;
    text: (failed: string) => string;
    next: string;
    button: string;
    surprise: string;
  };
  broadcastPaused: {
    subject: (email: string) => string;
    spam: (count: string, sent: string) => string;
    bounces: (count: string, sent: string) => string;
    next: string;
    button: string;
    surprise: string;
  };
  campaignMessage: {
    subject: (contact: string, campaign: string) => string;
    text: (contact: string, campaign: string) => string;
    /** A contact without a name and an email address. */
    someone: string;
    button: string;
    surprise: string;
  };
  spamMessage: {
    subject: (form: string, campaign: string) => string;
    text: (form: string) => string;
    button: string;
  };
  security: {
    from: (address: string) => string;
    button: string;
    surprise: string;
    events: SecurityWords;
  };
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
    text: (from) => `${from} invited you to Vocator.`,
    next: 'Choose a password to start. The link works once, within 48 hours.',
    button: 'Choose your password',
    surprise: 'Do you not know who sent this? Then you can ignore this email.',
  },
  code: {
    subject: (code) => `${code} is your code for Vocator`,
    title: 'Your code',
    text: (minutes) =>
      `Type this code in Vocator. It works once, within ${minutes} minutes. Never give it to someone else.`,
    surprise:
      'Did you not ask for this? Then someone knows your password. Sign in and choose a new one.',
  },
  test: {
    subject: 'Test email from Vocator',
    text: 'These settings work: Vocator can send email with them.',
    next: 'These settings are saved, and Vocator now uses them.',
    surprise: 'Did you not ask for this? Then tell an administrator of your Vocator.',
  },
  emailRequest: {
    subject: (name) => `${name} requests an email change`,
    title: 'Request for an email change',
    text: (name, before, after) =>
      `${name} wants to change the email address of their Vocator account from ${before} to ${after}.`,
    next: 'Open the request to approve or decline it. Until then nothing changes.',
    button: 'View the request',
    surprise: (name) =>
      `Not sure that this request is from ${name}? Ask them first, because they will sign in with the new address.`,
  },
  importEnd: {
    done: (file) => `Your import of ${file} is done`,
    stopped: (file) => `Your import of ${file} stopped`,
    counts: (added, updated, skipped) =>
      `New contacts: ${added}. Updated: ${updated}. Skipped rows: ${skipped}.`,
    duplicates: (count) => `Possible duplicates: ${count}. You can merge them from the report.`,
    goOn: 'What was imported stays. You can go on with the rest within 24 hours.',
    button: 'See the report',
    surprise: 'You get this email because you started this import in Vocator.',
  },
  appEnds: {
    subject: (app) => `The app ${app} stops soon`,
    text: (app, day) =>
      `The app ${app} can use the API of Vocator up to and including ${day}. After that, its key stops working.`,
    next: 'Is the app still in use? Then choose a later end date. The key stays the same.',
    button: 'Open the app',
    surprise: 'You get this email because you made this app, or because you are an administrator.',
  },
  formSent: {
    subject: (form) => `New entry of ${form}`,
    text: (form, when) => `Someone sent the form ${form} on ${when}.`,
    next: 'You can see everything about this entry in Vocator.',
    button: 'Open the entry',
    surprise: 'You get this email because a colleague chose you in the actions of this form.',
  },
  campaignPaused: {
    subject: (campaign) => `The campaign ${campaign} is paused`,
    text: (failed) =>
      `Within an hour, a step did not work for ${failed} runs. That is more than half of them, so Vocator paused the campaign.`,
    next: 'Nobody goes on for now, and new form entries are kept. Solve the problem, and then continue the campaign.',
    button: 'Open the campaign',
    surprise:
      'You get this email because you put this campaign live, or because you are an administrator.',
  },
  broadcastPaused: {
    subject: (email) => `The broadcast of ${email} is paused`,
    spam: (count, sent) =>
      `Of the ${sent} emails that went out, ${count} were marked as spam. Vocator paused the rest.`,
    bounces: (count, sent) =>
      `Of the ${sent} emails that went out, ${count} did not arrive. Vocator paused the rest.`,
    next: 'If you go on, inboxes and your mail service can start to refuse your emails. Look at who is in the segments first. After that, you can continue or stop the broadcast.',
    button: 'Open the broadcast',
    surprise: 'You get this email because you started this broadcast in Vocator.',
  },
  campaignMessage: {
    subject: (contact, campaign) => `${contact} in the campaign ${campaign}`,
    text: (contact, campaign) => `This is about ${contact}, who is in the campaign ${campaign}.`,
    someone: 'A contact',
    button: 'Open the contact',
    surprise: 'You get this email because a campaign sends it to you.',
  },
  spamMessage: {
    subject: (form, campaign) => `Suspected spam from ${form} in the campaign ${campaign}`,
    text: (form) => `This is about an entry of the form ${form} that looks like spam.`,
    button: 'Look at the entry',
  },
  security: {
    from: (address) => `It was done from the IP address ${address}.`,
    button: 'Look at your security settings',
    surprise:
      'Was this not you? Choose a new password at once, and tell an administrator of your Vocator.',
    events: {
      appOn: {
        subject: 'An authenticator app was added to your account',
        text: () => 'From now on you need a code from this app to sign in to Vocator.',
      },
      appOff: {
        subject: 'The authenticator app was removed from your account',
        text: () => 'Its codes no longer work to sign in to Vocator.',
      },
      emailOn: {
        subject: 'You now get codes by email to sign in',
        text: () => 'From now on Vocator emails you a code after your password.',
      },
      emailOff: {
        subject: 'You no longer get codes by email to sign in',
        text: () => 'Codes by email are switched off for your Vocator account.',
      },
      passkeyAdded: {
        subject: 'A passkey was added to your account',
        text: ({ name }) => `You can now sign in to Vocator with the passkey “${name}”.`,
      },
      passkeyRemoved: {
        subject: 'A passkey was removed from your account',
        text: ({ name }) => `The passkey “${name}” no longer works for Vocator.`,
      },
      codesNew: {
        subject: 'You have new backup codes',
        text: () => 'The backup codes for Vocator that you had before no longer work.',
      },
      codeUsed: {
        subject: 'Someone signed in with one of your backup codes',
        text: () => 'That code no longer works. You can make new ones in your security settings.',
      },
      reset: {
        subject: 'Your second step was reset',
        text: ({ by }) =>
          `${by ?? 'Someone on the server'} removed your authenticator app, codes by email, passkeys and backup codes. You were signed out everywhere, and sign in with your password.`,
      },
      passwordChanged: {
        subject: 'Your password was changed',
        text: () => 'The password of your Vocator account was changed.',
      },
      wrongCodes: {
        subject: 'Someone typed wrong codes for your account',
        text: () =>
          'Someone gave the right password for your Vocator account, and then three wrong codes in a row. If this was not you, someone else knows your password.',
      },
      emailChanged: {
        subject: 'Your email address was changed',
        text: ({ by, before, after }) =>
          `The email address of your Vocator account was changed from ${before} to ${after} by ${by}. You sign in with the new one.`,
      },
      emailDeclined: {
        subject: 'Your email change was declined',
        text: ({ by, before, after }) =>
          `${by} declined your request to change the email address of your Vocator account to ${after}. You still sign in with ${before}.`,
      },
    },
  },
};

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
    text: (from) => `${from} nodigt je uit voor Vocator.`,
    next: 'Kies een wachtwoord om te beginnen. De link werkt één keer, binnen 48 uur.',
    button: 'Kies je wachtwoord',
    surprise: 'Weet je niet van wie dit komt? Dan kun je deze e-mail negeren.',
  },
  code: {
    subject: (code) => `${code} is je code voor Vocator`,
    title: 'Je code',
    text: (minutes) =>
      `Vul deze code in bij Vocator. De code werkt één keer, binnen ${minutes} minuten. Geef hem nooit aan iemand anders.`,
    surprise:
      'Heb je hier niet om gevraagd? Dan kent iemand je wachtwoord. Log in en kies een nieuw wachtwoord.',
  },
  test: {
    subject: 'Testmail van Vocator',
    text: 'Deze instellingen werken: Vocator kan er e-mail mee versturen.',
    next: 'Deze instellingen zijn opgeslagen, en Vocator gebruikt ze nu.',
    surprise: 'Heb je hier niet om gevraagd? Vertel het dan een beheerder van je Vocator.',
  },
  emailRequest: {
    subject: (name) => `${name} vraagt een ander e-mailadres aan`,
    title: 'Aanvraag voor een ander e-mailadres',
    text: (name, before, after) =>
      `${name} wil het e-mailadres van het eigen account bij Vocator wijzigen van ${before} naar ${after}.`,
    next: 'Open de aanvraag om die goed te keuren of af te wijzen. Tot die tijd verandert er niets.',
    button: 'Aanvraag bekijken',
    surprise: (name) =>
      `Weet je niet zeker of deze aanvraag van ${name} komt? Vraag het eerst na, want met het nieuwe adres kan iemand inloggen.`,
  },
  importEnd: {
    done: (file) => `Je import van ${file} is klaar`,
    stopped: (file) => `Je import van ${file} is gestopt`,
    counts: (added, updated, skipped) =>
      `Nieuwe contacten: ${added}. Bijgewerkt: ${updated}. Overgeslagen rijen: ${skipped}.`,
    duplicates: (count) =>
      `Mogelijk dubbele contacten: ${count}. Je kunt ze samenvoegen vanuit het rapport.`,
    goOn: 'Wat al geïmporteerd is, blijft. Je kunt binnen 24 uur doorgaan met de rest.',
    button: 'Rapport bekijken',
    surprise: 'Je krijgt deze e-mail omdat je deze import in Vocator hebt gestart.',
  },
  appEnds: {
    subject: (app) => `De app ${app} stopt binnenkort`,
    text: (app, day) =>
      `De app ${app} kan de API van Vocator gebruiken tot en met ${day}. Daarna werkt de sleutel niet meer.`,
    next: 'Is de app nog in gebruik? Kies dan een latere einddatum. De sleutel blijft hetzelfde.',
    button: 'App openen',
    surprise: 'Je krijgt deze e-mail omdat je deze app hebt gemaakt, of omdat je beheerder bent.',
  },
  formSent: {
    subject: (form) => `Nieuwe inzending van ${form}`,
    text: (form, when) => `Iemand heeft het formulier ${form} verstuurd op ${when}.`,
    next: 'Alles over deze inzending zie je in Vocator.',
    button: 'Inzending openen',
    surprise:
      'Je krijgt deze e-mail omdat een collega jou heeft gekozen in de acties van dit formulier.',
  },
  campaignPaused: {
    subject: (campaign) => `De campagne ${campaign} is gepauzeerd`,
    text: (failed) =>
      `Binnen een uur werkte een stap niet bij ${failed} doorlopen. Dat is meer dan de helft, dus heeft Vocator de campagne gepauzeerd.`,
    next: 'Niemand gaat nu verder, en nieuwe inzendingen worden bewaard. Los het probleem op en hervat daarna de campagne.',
    button: 'Campagne openen',
    surprise:
      'Je krijgt deze e-mail omdat je deze campagne live hebt gezet, of omdat je beheerder bent.',
  },
  broadcastPaused: {
    subject: (email) => `De broadcast van ${email} is gepauzeerd`,
    spam: (count, sent) =>
      `Van de ${sent} verstuurde e-mails zijn er ${count} als spam gemarkeerd. Vocator heeft de rest gepauzeerd.`,
    bounces: (count, sent) =>
      `Van de ${sent} verstuurde e-mails zijn er ${count} niet aangekomen. Vocator heeft de rest gepauzeerd.`,
    next: 'Als je doorgaat, kunnen inboxen en je maildienst je e-mails gaan weigeren. Kijk eerst wie er in de segmenten zitten. Daarna kun je de broadcast hervatten of stoppen.',
    button: 'Broadcast openen',
    surprise: 'Je krijgt deze e-mail omdat je deze broadcast in Vocator hebt gestart.',
  },
  campaignMessage: {
    subject: (contact, campaign) => `${contact} in de campagne ${campaign}`,
    text: (contact, campaign) => `Dit gaat over ${contact}, in de campagne ${campaign}.`,
    someone: 'Een contact',
    button: 'Contact openen',
    surprise: 'Je krijgt deze e-mail omdat een campagne die aan jou stuurt.',
  },
  spamMessage: {
    subject: (form, campaign) => `Vermoedelijke spam van ${form} in de campagne ${campaign}`,
    text: (form) => `Dit gaat over een inzending van het formulier ${form} die op spam lijkt.`,
    button: 'Inzending bekijken',
  },
  security: {
    from: (address) => `Dit gebeurde vanaf het IP-adres ${address}.`,
    button: 'Je beveiliging bekijken',
    surprise:
      'Was jij dit niet? Kies dan meteen een nieuw wachtwoord en vertel het een beheerder van je Vocator.',
    events: {
      appOn: {
        subject: 'Er is een authenticator-app aan je account toegevoegd',
        text: () => 'Vanaf nu heb je een code uit deze app nodig om in te loggen bij Vocator.',
      },
      appOff: {
        subject: 'De authenticator-app is van je account verwijderd',
        text: () => 'Met de codes uit deze app kun je niet meer inloggen bij Vocator.',
      },
      emailOn: {
        subject: 'Je krijgt nu codes per e-mail om in te loggen',
        text: () => 'Vanaf nu mailt Vocator je na je wachtwoord een code.',
      },
      emailOff: {
        subject: 'Je krijgt geen codes per e-mail meer om in te loggen',
        text: () => 'Codes per e-mail zijn uitgeschakeld voor je account bij Vocator.',
      },
      passkeyAdded: {
        subject: 'Er is een passkey aan je account toegevoegd',
        text: ({ name }) => `Je kunt nu bij Vocator inloggen met de passkey ‘${name}’.`,
      },
      passkeyRemoved: {
        subject: 'Er is een passkey van je account verwijderd',
        text: ({ name }) => `De passkey ‘${name}’ werkt niet meer bij Vocator.`,
      },
      codesNew: {
        subject: 'Je hebt nieuwe back-upcodes',
        text: () => 'De back-upcodes voor Vocator die je eerder had, werken niet meer.',
      },
      codeUsed: {
        subject: 'Er is ingelogd met een van je back-upcodes',
        text: () => 'Die code werkt niet meer. Bij je beveiliging kun je nieuwe maken.',
      },
      reset: {
        subject: 'Je tweede stap is gereset',
        text: ({ by }) =>
          `${by ?? 'Iemand op de server'} heeft je authenticator-app, codes per e-mail, passkeys en back-upcodes verwijderd. Je bent overal uitgelogd en logt in met je wachtwoord.`,
      },
      passwordChanged: {
        subject: 'Je wachtwoord is gewijzigd',
        text: () => 'Het wachtwoord van je account bij Vocator is gewijzigd.',
      },
      wrongCodes: {
        subject: 'Iemand heeft verkeerde codes ingevuld voor je account',
        text: () =>
          'Iemand gaf het goede wachtwoord van je account bij Vocator, en daarna drie keer achter elkaar een verkeerde code. Was jij dit niet? Dan kent iemand anders je wachtwoord.',
      },
      emailChanged: {
        subject: 'Je e-mailadres is gewijzigd',
        text: ({ by, before, after }) =>
          `Het e-mailadres van je account bij Vocator is door ${by} gewijzigd van ${before} naar ${after}. Je logt in met het nieuwe adres.`,
      },
      emailDeclined: {
        subject: 'Je aanvraag voor een ander e-mailadres is afgewezen',
        text: ({ by, before, after }) =>
          `${by} heeft je aanvraag afgewezen om het e-mailadres van je account bij Vocator te wijzigen naar ${after}. Je logt nog steeds in met ${before}.`,
      },
    },
  },
};

export const words: Record<string, Words> = { en, nl };

/** The words for one event. */
export function securityWords(language: string, event: SecurityEvent) {
  const { subject, text } = sure(words[language]).security.events[event.kind];
  // TypeScript does not see that the words and the event are of the same kind.
  return { subject, text: (text as (event: SecurityEvent) => string)(event) };
}
