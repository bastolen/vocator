const en = {
  senders: 'Senders',
  sendersText: 'Who emails come from. Each email can choose one under Details.',
  addSender: 'Add sender',
  newSender: 'New sender',
  noSenders: 'No senders yet',
  noSendersText: 'Vocator sends no email until there is a sender.',
  /** After the address. */
  through: (service: string) => `through ${service}`,
  noService: 'No mail service',
  domainWrong: 'Domain not right',
  inEnv: 'In .env',

  defaults: 'Default senders',
  defaultsText:
    'Who sends an email that does not choose a sender itself. Google advises to keep marketing and service emails apart.',
  forMarketing: 'For marketing emails',
  forService: 'For service emails',
  forServiceHint: 'Also for invitations, codes to sign in and other emails of Vocator itself.',
  forServiceNote: 'Also invitations and codes to sign in',
  defaultSender: 'Default sender',
  isDefault: 'Default for all emails',
  isMarketing: 'Default for marketing',
  isService: 'Default for service emails',

  services: 'Mail services',
  servicesText: 'What Vocator sends emails with. Several senders can use the same one.',
  addService: 'Add mail service',
  newService: 'New mail service',
  senderCount: (count: number) => (count === 1 ? '1 sender' : `${count} senders`),
  notUsed: 'No sender uses it',
  broken: 'Does not work',
  serviceBroken: 'The saved password or key cannot be read, so its senders send no email.',
  serviceBrokenText: 'SECRET on the server has changed. Fill in the settings again.',
  serviceGone: 'The plugin of this mail service did not start, so its senders send no email.',
  serviceGoneText: 'Look under Plugins what is wrong, or choose another service for the senders.',
  someBroken: 'Some senders cannot send email.',
  someBrokenText: 'Their mail service does not work. Open it to see why.',

  name: 'Name of the service (optional)',
  nameHint: 'To tell it apart when you have more than one, such as Mailjet for the newsletter.',
  firstSender: 'Sender',
  firstSenderText: 'The first one that uses this service. The service has to allow this address.',
  senderText: 'The mail service has to allow this address.',
  service: 'Mail service',
  testWithoutSender: 'No sender uses this service yet, so saving does not send a test email.',

  deleteService: 'Delete mail service',
  deleteServiceTitle: (name: string) => `Delete ${name}?`,
  deleteServiceText:
    'Vocator forgets its keys. Reports that still come in for emails that it sent do not count any more.',
  serviceUsed: 'A sender still uses this mail service. Choose another one for that sender first.',
  serviceDeleted: 'The mail service is deleted',
  deleteSender: 'Delete sender',
  deleteSenderTitle: (name: string) => `Delete ${name}?`,
  deleteSenderText: 'Emails that you sent stay as they are.',
  deleteSenderUsed: (count: number) =>
    count === 1
      ? '1 email chooses this sender. It comes from the default sender after this.'
      : `${count} emails choose this sender. They come from the default sender after this.`,
  isDefaultText: 'This is a default sender. Choose another default before you delete it.',
  senderDeleted: 'The sender is deleted',
  delete: 'Delete',
  more: (name: string) => `More for ${name}`,
  notThere: 'This is not there any more.',
};

const nl: typeof en = {
  senders: 'Afzenders',
  sendersText: 'Van wie e-mails komen. Elke e-mail kan er een kiezen onder Details.',
  addSender: 'Afzender toevoegen',
  newSender: 'Nieuwe afzender',
  noSenders: 'Nog geen afzenders',
  noSendersText: 'Vocator verstuurt geen e-mail tot er een afzender is.',
  through: (service) => `via ${service}`,
  noService: 'Geen maildienst',
  domainWrong: 'Domein niet goed',
  inEnv: 'In .env',

  defaults: 'Standaardafzenders',
  defaultsText:
    'Van wie een e-mail komt die zelf geen afzender kiest. Google raadt aan om marketing en service-e-mails uit elkaar te houden.',
  forMarketing: 'Voor marketing',
  forService: 'Voor service-e-mails',
  forServiceHint: 'Ook voor uitnodigingen, inlogcodes en andere e-mails van Vocator zelf.',
  forServiceNote: 'Ook uitnodigingen en inlogcodes',
  defaultSender: 'Standaardafzender',
  isDefault: 'Standaard voor alle e-mails',
  isMarketing: 'Standaard voor marketing',
  isService: 'Standaard voor service-e-mails',

  services: 'Maildiensten',
  servicesText: 'Waarmee Vocator e-mails verstuurt. Meer afzenders kunnen dezelfde gebruiken.',
  addService: 'Maildienst toevoegen',
  newService: 'Nieuwe maildienst',
  senderCount: (count) => (count === 1 ? '1 afzender' : `${count} afzenders`),
  notUsed: 'Geen afzender gebruikt deze',
  broken: 'Werkt niet',
  serviceBroken:
    'Het opgeslagen wachtwoord of de sleutel is niet te lezen, dus de afzenders versturen geen e-mail.',
  serviceBrokenText: 'SECRET op de server is gewijzigd. Vul de instellingen opnieuw in.',
  serviceGone:
    'De plugin van deze maildienst is niet gestart, dus de afzenders versturen geen e-mail.',
  serviceGoneText: 'Kijk onder Plugins wat er mis is, of kies een andere dienst voor de afzenders.',
  someBroken: 'Sommige afzenders kunnen geen e-mail versturen.',
  someBrokenText: 'Hun maildienst werkt niet. Open die om te zien waarom.',

  name: 'Naam van de dienst (optioneel)',
  nameHint: 'Om hem te herkennen als je er meer hebt, zoals Mailjet voor de nieuwsbrief.',
  firstSender: 'Afzender',
  firstSenderText:
    'De eerste die deze dienst gebruikt. De dienst moet versturen vanaf dit adres toestaan.',
  senderText: 'De maildienst moet versturen vanaf dit adres toestaan.',
  service: 'Maildienst',
  testWithoutSender:
    'Nog geen afzender gebruikt deze dienst, dus bij het opslaan gaat er geen testmail uit.',

  deleteService: 'Maildienst verwijderen',
  deleteServiceTitle: (name) => `${name} verwijderen?`,
  deleteServiceText:
    'Vocator vergeet de sleutels. Rapporten die nog binnenkomen over e-mails die hiermee zijn verstuurd, tellen niet meer.',
  serviceUsed: 'Een afzender gebruikt deze maildienst nog. Kies daar eerst een andere voor.',
  serviceDeleted: 'De maildienst is verwijderd',
  deleteSender: 'Afzender verwijderen',
  deleteSenderTitle: (name) => `${name} verwijderen?`,
  deleteSenderText: 'E-mails die je hebt verstuurd, blijven zoals ze zijn.',
  deleteSenderUsed: (count) =>
    count === 1
      ? '1 e-mail kiest deze afzender. Die komt hierna van de standaardafzender.'
      : `${count} e-mails kiezen deze afzender. Die komen hierna van de standaardafzender.`,
  isDefaultText:
    'Dit is een standaardafzender. Kies eerst een andere standaard voordat je deze verwijdert.',
  senderDeleted: 'De afzender is verwijderd',
  delete: 'Verwijderen',
  more: (name) => `Meer voor ${name}`,
  notThere: 'Dit is er niet meer.',
};

export const mailWords = { en, nl };
