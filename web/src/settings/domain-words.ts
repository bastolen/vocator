import type { DomainWhy } from '@vocator/plugin-kit/server';

import type { DomainPartName } from '../../../server/src/domain-check.ts';

const en = {
  title: 'Domain check',
  intro: (domain: string) =>
    `Inboxes trust your emails more when these three are right for ${domain}. Vocator also sends when they are not.`,
  again: 'Check again',
  checkedAt: (when: string) => `Checked on ${when}`,
  states: {
    good: 'Right',
    advice: 'Right, can be stronger',
    wrong: 'Not right',
    unknown: 'Not known',
    pending: 'Waiting',
  },
  what: {
    spf: 'Says which servers may send for your domain',
    dkim: 'Signs each email, so nobody can change it on the way',
    dmarc: 'Says what inboxes do with fakes of your domain',
  } as Record<DomainPartName, string>,
  /** For a reason that does not say enough by itself. The one of the part goes first. */
  why: {
    missing: 'The record is not there, or not complete.',
    several: 'There is more than one record, so inboxes use none of them. Keep one.',
    invalid: 'Inboxes cannot read this record.',
    'too-many':
      'The record needs more than 10 lookups, so inboxes stop reading it. Take out services that you do not use.',
    everyone:
      'The record ends in “+all”, so everyone may send for your domain. Change that to “~all”.',
    empty: 'The key was taken back. Ask your mail provider for a new one.',
    short:
      'The key is shorter than 1024 bits, so Gmail does not accept it. Ask your mail provider for a longer one.',
    pending:
      'The mail service did not see the records yet. That can take up to 72 hours after you add them.',
    'not-there': 'The mail service does not know this domain. Add it there, and check again.',
    'only-address':
      'At the mail service, only the email address is verified. Verify the whole domain there.',
    off: 'The mail service does not sign emails from this domain yet. Turn on DKIM there.',
    'at-service': 'The mail service does not find your own key. Look there for what is wrong.',
    'own-domain': 'The mail service takes care of this with its own domain.',
    'no-name':
      'Only your mail server knows the name of this record. Fill it in, and Vocator can check it.',
    none: 'Inboxes let fakes through for now. With “p=reject” they refuse them.',
    quarantine: 'Inboxes put fakes in the spam folder. With “p=reject” they refuse them.',
    testing: 'The record says that this is a test, so inboxes are less strict.',
    offline: 'The mail service did not answer. Check again later.',
    key: 'The mail service refuses the key.',
    access:
      'The key may send emails, but not look at the domain. The documentation says which right it needs.',
    dns: 'The DNS did not answer. Check again later.',
  } as Record<DomainWhy, string>,
  whyIn: {
    spf: { missing: 'The record does not have your mail server in it, or is not there.' },
    dkim: {},
    dmarc: { missing: 'There is no record, so inboxes do not know what to do with fakes.' },
  } as Record<DomainPartName, Partial<Record<DomainWhy, string>>>,
  /** With SMTP, where the servers behind the mail server are not known. */
  spfGood: 'There is a record. Only your mail provider knows whether its servers are in it.',
  add: 'Add this at the company that manages your domain:',
  addSeveral: 'Add these at the company that manages your domain:',
  replace: 'Put this in the place of the record that is there:',
  strict:
    'This also stops other emails from your domain when their SPF or DKIM is not right, such as from your invoices or your website. Check those first.',
  type: 'Type',
  name: 'Name',
  value: 'Value',
  found: 'Show the record that is there',
  dismiss: 'Dismiss',
  dismissPart: (part: string) => `Dismiss the warning about ${part}`,
  dismissed: 'This warning is dismissed for everyone, until something changes.',
  back: 'Show again',
  backPart: (part: string) => `Show the warning about ${part} again`,
  dkimName: 'Name of the DKIM record',
  dkimHint: 'Your mail provider tells you this, such as mail._domainkey.example.com',
};

const nl: typeof en = {
  title: 'Domeincontrole',
  intro: (domain) =>
    `Inboxen vertrouwen je e-mails meer als deze drie goed staan voor ${domain}. Vocator verstuurt ook als dat niet zo is.`,
  again: 'Opnieuw controleren',
  checkedAt: (when) => `Gecontroleerd op ${when}`,
  states: {
    good: 'Goed',
    advice: 'Goed, kan sterker',
    wrong: 'Niet goed',
    unknown: 'Niet bekend',
    pending: 'Wacht',
  },
  what: {
    spf: 'Zegt welke servers voor je domein mogen versturen',
    dkim: 'Ondertekent elke e-mail, zodat niemand hem onderweg kan veranderen',
    dmarc: 'Zegt wat inboxen doen met vervalsingen van je domein',
  },
  why: {
    missing: 'Het record is er niet, of is niet compleet.',
    several: 'Er is meer dan één record, dus inboxen gebruiken er geen. Houd er één over.',
    invalid: 'Inboxen kunnen dit record niet lezen.',
    'too-many':
      'Het record heeft meer dan 10 lookups nodig, dus inboxen stoppen met lezen. Haal diensten weg die je niet gebruikt.',
    everyone:
      'Het record eindigt op “+all”, dus iedereen mag voor je domein versturen. Maak daar “~all” van.',
    empty: 'De sleutel is ingetrokken. Vraag je mailprovider om een nieuwe.',
    short:
      'De sleutel is korter dan 1024 bits, dus Gmail accepteert hem niet. Vraag je mailprovider om een langere.',
    pending:
      'De maildienst zag de records nog niet. Dat kan tot 72 uur duren nadat je ze toevoegt.',
    'not-there': 'De maildienst kent dit domein niet. Voeg het daar toe, en controleer opnieuw.',
    'only-address':
      'Bij de maildienst is alleen het e-mailadres geverifieerd. Verifieer daar het hele domein.',
    off: 'De maildienst ondertekent e-mails van dit domein nog niet. Zet DKIM daar aan.',
    'at-service': 'De maildienst vindt je eigen sleutel niet. Kijk daar wat er mis is.',
    'own-domain': 'De maildienst regelt dit met een eigen domein.',
    'no-name':
      'Alleen je mailserver kent de naam van dit record. Vul hem in, dan kan Vocator het controleren.',
    none: 'Inboxen laten vervalsingen nu door. Met “p=reject” weigeren ze die.',
    quarantine: 'Inboxen zetten vervalsingen in de spammap. Met “p=reject” weigeren ze die.',
    testing: 'Het record zegt dat dit een test is, dus inboxen zijn minder streng.',
    offline: 'De maildienst antwoordde niet. Controleer het later opnieuw.',
    key: 'De maildienst weigert de sleutel.',
    access:
      'De sleutel mag e-mails versturen, maar het domein niet bekijken. In de documentatie staat welk recht nodig is.',
    dns: 'De DNS antwoordde niet. Controleer het later opnieuw.',
  },
  whyIn: {
    spf: { missing: 'Je mailserver staat niet in het record, of het record is er niet.' },
    dkim: {},
    dmarc: {
      missing: 'Er is geen record, dus inboxen weten niet wat ze met vervalsingen moeten doen.',
    },
  },
  spfGood: 'Er is een record. Alleen je mailprovider weet of zijn servers erin staan.',
  add: 'Voeg dit toe bij het bedrijf dat je domein beheert:',
  addSeveral: 'Voeg deze toe bij het bedrijf dat je domein beheert:',
  replace: 'Zet dit in de plaats van het record dat er staat:',
  strict:
    'Dit houdt ook andere e-mails van je domein tegen als hun SPF of DKIM niet goed is, zoals die van je facturen of je website. Controleer die eerst.',
  type: 'Type',
  name: 'Naam',
  value: 'Waarde',
  found: 'Toon het record dat er staat',
  dismiss: 'Negeren',
  dismissPart: (part) => `Waarschuwing over ${part} negeren`,
  dismissed: 'Iedereen negeert deze waarschuwing, tot er iets verandert.',
  back: 'Weer tonen',
  backPart: (part) => `Waarschuwing over ${part} weer tonen`,
  dkimName: 'Naam van het DKIM-record',
  dkimHint: 'Je mailprovider geeft je deze, zoals mail._domainkey.example.com',
};

export const domainWords = { en, nl };
