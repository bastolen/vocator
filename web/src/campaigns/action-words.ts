/** The words of the steps that change a contact, tell someone, or start and leave a campaign. */
const en = {
  kinds: {
    fields: 'Change fields',
    tags: 'Change tags',
    owner: 'Change owner',
    segment: 'Change segments',
    score: 'Change score',
    subscription: 'Change subscription',
    note: 'Add a note',
    colleague: 'Tell a colleague',
    system: 'Tell a system',
    start: 'Start campaign',
    delete: 'Delete contact',
  },
  choose: 'Choose',

  // Fields
  field: 'Field',
  addField: 'Add a field',
  removeField: (field: string) => `Remove ${field}`,
  aField: 'the field',
  how: 'What happens',
  hows: {
    set: 'Fill in a value',
    text: 'Fill in a value',
    copy: 'Copy a value',
    add: 'Add or subtract',
    now: 'Fill in the date',
    empty: 'Make it empty',
  },
  value: 'Value',
  valueHint: 'Type {{ to fill in something, such as an answer.',
  from: 'Copy from',
  fromHint: 'When there is nothing to copy, the field stays as it is.',
  amount: 'Amount',
  amountHint: 'Use a minus sign to subtract. An empty field counts as 0.',
  days: 'Days from then',
  daysHint: '0 is the day that someone gets here. Use a minus sign for days before it.',

  // Owner
  owner: 'Who becomes the owner',
  ownerWays: {
    one: 'Always the same colleague',
    turn: 'A few colleagues in turn',
    none: 'Nobody',
  },
  colleague: 'Colleague',
  colleagues: 'Colleagues',
  turnHint: 'Each contact goes to the next one. Whoever cannot sign in any more misses a turn.',
  inTurn: (names: string) => `${names} in turn`,
  noOwner: 'No owner',

  // Subscription
  subscription: 'Marketing emails',
  subscriptions: { unsubscribed: 'Unsubscribe', subscribed: 'Subscribe again' },

  // Note and message
  note: 'Note',
  noteHint: 'Type {{ to fill in something, such as an answer. Sensitive fields stay out of it.',
  message: 'Message',
  to: 'Who gets the email',
  tos: {
    user: 'A colleague',
    owner: 'The owner of the contact',
    address: 'Another address',
  },
  ownerHint: 'Without an owner, nobody gets it and the contact goes on.',
  addressHint: 'Someone at this address gets no link to the contact.',
  address: 'Email address',
  language: 'Language around the message',

  // Start and leave
  which: 'Which campaign',
  whiches: { this: 'This campaign', other: 'Another campaign' },
  campaign: 'Campaign',
  noCampaigns: 'There is no other campaign yet.',
  startThis:
    'The contact starts again with the same answers. When people can only be in it once at a time, this run ends first.',
  startOther:
    'The rules of that campaign say whether the contact may start. The answers go along when both start with the same form.',
  circle: 'Vocator stops when campaigns start each other ten times in a row within a day.',
  leaveOther: 'All runs of this person in that campaign end. This one goes on.',
  again: 'This campaign again',
  goneCampaign: 'A campaign that was deleted',

  // Delete
  deleteText:
    'This deletes the contact for good, with the timeline, the notes and the forms they sent. All their runs in other campaigns end too. You can’t undo it.',
  cannotUndo: 'Can’t be undone',
  deletesLive:
    'This campaign deletes contacts for good, with everything about them. You can’t undo that.',

  /** What a step did, in the timeline. */
  started: {
    started: 'Started',
    kept: 'Starts when that campaign continues after its pause',
    before: 'Did not start, because this person was in it before',
    busy: 'Did not start, because this person is still in it',
    'not-live': 'Did not start, because that campaign is not live',
    circle: 'Did not start, because campaigns started each other ten times in a row',
  },
  told: {
    sent: 'Sent',
    'no-owner': 'Nobody got an email, because there is no owner',
    'test-mode': 'Nothing was sent, because test mode is on',
  },
  inTest: 'In a test, this step changes nothing and sends nothing.',
};

const nl: typeof en = {
  kinds: {
    fields: 'Velden wijzigen',
    tags: 'Tags wijzigen',
    owner: 'Eigenaar wijzigen',
    segment: 'Segmenten wijzigen',
    score: 'Score wijzigen',
    subscription: 'Inschrijving wijzigen',
    note: 'Notitie toevoegen',
    colleague: 'Een collega inlichten',
    system: 'Een systeem inlichten',
    start: 'Campagne starten',
    delete: 'Contact verwijderen',
  },
  choose: 'Kies',

  field: 'Veld',
  addField: 'Veld toevoegen',
  removeField: (field) => `${field} verwijderen`,
  aField: 'Het veld',
  how: 'Wat er gebeurt',
  hows: {
    set: 'Een waarde invullen',
    text: 'Een waarde invullen',
    copy: 'Een waarde kopiëren',
    add: 'Optellen of aftrekken',
    now: 'De datum invullen',
    empty: 'Leegmaken',
  },
  value: 'Waarde',
  valueHint: 'Typ {{ om iets in te vullen, zoals een antwoord.',
  from: 'Kopiëren van',
  fromHint: 'Als er niets te kopiëren is, blijft het veld zoals het is.',
  amount: 'Aantal',
  amountHint: 'Gebruik een minteken om af te trekken. Een leeg veld telt als 0.',
  days: 'Dagen vanaf dan',
  daysHint: '0 is de dag dat iemand hier komt. Gebruik een minteken voor dagen ervoor.',

  owner: 'Wie de eigenaar wordt',
  ownerWays: {
    one: 'Altijd dezelfde collega',
    turn: 'Een paar collega’s om de beurt',
    none: 'Niemand',
  },
  colleague: 'Collega',
  colleagues: 'Collega’s',
  turnHint: 'Elk contact gaat naar de volgende. Wie niet meer kan inloggen, slaat een beurt over.',
  inTurn: (names) => `${names} om de beurt`,
  noOwner: 'Geen eigenaar',

  subscription: 'Marketingmails',
  subscriptions: { unsubscribed: 'Uitschrijven', subscribed: 'Weer inschrijven' },

  note: 'Notitie',
  noteHint: 'Typ {{ om iets in te vullen, zoals een antwoord. Gevoelige velden komen er niet in.',
  message: 'Bericht',
  to: 'Wie de e-mail krijgt',
  tos: {
    user: 'Een collega',
    owner: 'De eigenaar van het contact',
    address: 'Een ander adres',
  },
  ownerHint: 'Zonder eigenaar krijgt niemand de e-mail en gaat het contact verder.',
  addressHint: 'Iemand op dit adres krijgt geen link naar het contact.',
  address: 'E-mailadres',
  language: 'Taal rond het bericht',

  which: 'Welke campagne',
  whiches: { this: 'Deze campagne', other: 'Een andere campagne' },
  campaign: 'Campagne',
  noCampaigns: 'Er is nog geen andere campagne.',
  startThis:
    'Het contact begint opnieuw met dezelfde antwoorden. Als mensen er maar één keer tegelijk in kunnen zitten, eindigt eerst deze doorloop.',
  startOther:
    'De regels van die campagne bepalen of het contact mag beginnen. De antwoorden gaan mee als beide met hetzelfde formulier beginnen.',
  circle: 'Vocator stopt als campagnes elkaar binnen een dag tien keer achter elkaar starten.',
  leaveOther: 'Elke doorloop van deze persoon in die campagne eindigt. Deze gaat verder.',
  again: 'Deze campagne opnieuw',
  goneCampaign: 'Een verwijderde campagne',

  deleteText:
    'Dit verwijdert het contact voorgoed, met de tijdlijn, de notities en de formulieren die deze persoon stuurde. Ook elke doorloop in andere campagnes eindigt. Je kunt dit niet ongedaan maken.',
  cannotUndo: 'Kan niet ongedaan worden gemaakt',
  deletesLive:
    'Deze campagne verwijdert contacten voorgoed, met alles over hen. Je kunt dat niet ongedaan maken.',

  started: {
    started: 'Gestart',
    kept: 'Start als die campagne na de pauze verdergaat',
    before: 'Niet gestart, omdat deze persoon er al eerder in zat',
    busy: 'Niet gestart, omdat deze persoon er nog in zit',
    'not-live': 'Niet gestart, omdat die campagne niet live is',
    circle: 'Niet gestart, omdat campagnes elkaar tien keer achter elkaar startten',
  },
  told: {
    sent: 'Verstuurd',
    'no-owner': 'Niemand kreeg een e-mail, omdat er geen eigenaar is',
    'test-mode': 'Er is niets verstuurd, omdat de testmodus aan staat',
  },
  inTest: 'In een test wijzigt en verstuurt deze stap niets.',
};

export const actionWords = { en, nl };
