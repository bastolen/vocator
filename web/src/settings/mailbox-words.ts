const en = {
  title: 'Mailbox for bounces',
  intro:
    'A mail server does not tell Vocator when an email comes back later. Vocator can read the mailbox where those emails arrive, and then stops sending to addresses that do not work.',
  none: 'Without a mailbox, Vocator only knows when an address is refused right away. A mail server never tells who marked an email as spam.',
  add: 'Set up mailbox',
  change: 'Change mailbox',
  remove: 'Remove mailbox',
  address: 'Address for bounces',
  addressHint:
    'Emails that cannot arrive come back here. The mail server has to allow it. People who reply still reach the sender.',
  formIntro:
    'Choose a mailbox that is only for this. Vocator reads it with IMAP, and never changes or deletes anything in it.',
  serverHint: 'Such as imap.example.com',
  userHint: 'Often the whole email address.',
  tls: 'Encrypted from the start, usually on port 993.',
  starttls: 'Switches to encryption first, usually on port 143.',
  saved: 'Vocator can read the mailbox',
  notChecked:
    'Vocator did not read it yet. The command bounce:read does that, on a schedule that you set up.',
  checked: (when: string) => `Vocator last read it on ${when}.`,
  failed: (when: string) => `Vocator could not read it on ${when}`,
  heard: (when: string) => `The last email came back on ${when}.`,
  broken: 'The saved password cannot be read.',
  brokenText: 'SECRET on the server has changed. Fill in the mailbox again.',
  removeTitle: 'Remove the mailbox?',
  removeText:
    'Vocator stops reading it, and emails come back to the sender again. The mailbox itself stays as it is.',
  removed: 'The mailbox is removed',
};

const nl: typeof en = {
  title: 'Mailbox voor bounces',
  intro:
    'Een mailserver vertelt Vocator niet wanneer een e-mail later terugkomt. Vocator kan de mailbox lezen waar die e-mails binnenkomen, en verstuurt dan niets meer naar adressen die niet werken.',
  none: 'Zonder mailbox weet Vocator alleen wanneer een adres meteen wordt geweigerd. Een mailserver vertelt nooit wie een e-mail als spam heeft gemarkeerd.',
  add: 'Mailbox instellen',
  change: 'Mailbox wijzigen',
  remove: 'Mailbox verwijderen',
  address: 'Adres voor bounces',
  addressHint:
    'E-mails die niet aankomen, komen hier terug. De mailserver moet dit toestaan. Wie antwoordt, bereikt nog steeds de afzender.',
  formIntro:
    'Kies een mailbox die alleen hiervoor is. Vocator leest hem met IMAP, en wijzigt of verwijdert er nooit iets in.',
  serverHint: 'Zoals imap.example.com',
  userHint: 'Vaak het hele e-mailadres.',
  tls: 'Vanaf het begin versleuteld, meestal op poort 993.',
  starttls: 'Schakelt eerst over op versleuteling, meestal op poort 143.',
  saved: 'Vocator kan de mailbox lezen',
  notChecked:
    'Vocator heeft hem nog niet gelezen. Dat doet het commando bounce:read, op een schema dat je zelf instelt.',
  checked: (when) => `Vocator las hem voor het laatst op ${when}.`,
  failed: (when) => `Vocator kon hem niet lezen op ${when}`,
  heard: (when) => `De laatste e-mail kwam terug op ${when}.`,
  broken: 'Het opgeslagen wachtwoord is niet te lezen.',
  brokenText: 'SECRET op de server is veranderd. Vul de mailbox opnieuw in.',
  removeTitle: 'De mailbox verwijderen?',
  removeText:
    'Vocator leest hem niet meer, en e-mails komen weer terug bij de afzender. De mailbox zelf blijft zoals hij is.',
  removed: 'De mailbox is verwijderd',
};

export const mailboxWords = { en, nl };
