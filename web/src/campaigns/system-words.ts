/** The words of the step that sends data to another system. */
const en = {
  method: 'Method',
  address: 'Address',
  addressHint:
    'Starts with https://. After the name of the system you can type {{ to fill in something.',
  format: 'Kind of content',
  formats: { json: 'JSON', text: 'Something else' },
  textHint: 'Add a Content-Type header to say what it is. Without one, it is plain text.',
  content: 'Content',
  contentHint: 'Type {{ to fill in something, such as an answer.',
  jsonHint:
    'Such as {"email": "{{contact:email}}"}. Without the quotes around a tag, a number stays a number.',
  headers: 'Headers',
  aHeader: 'the header',
  addHeader: 'Add a header',
  removeHeader: (name: string) => `Remove ${name}`,
  name: 'Header',
  value: 'Value',
  secret: 'Keep it secret',
  secretHint: 'For a key or a password. Nobody can read it again.',
  valueHint: 'It only goes to the address above. With another address, you fill it in again.',
  saveSecret: 'Save the value',
  secretSaved: 'The value is saved.',
  replaceSecret: 'Replace',
  answer:
    'When the system does not answer, or has a problem, Vocator tries again for up to a day. The answer itself changes nothing.',

  wouldSend: (method: string) => `Would send this with ${method} to:`,
  /** Why it did not work. */
  problems: {
    address: 'The address is not right',
    host: 'The host is not in the list of allowed hosts',
    private:
      'The host points to your own network, and that IP address is not in the list of allowed hosts',
    offline: 'The system does not answer',
    secret: 'The secret value of a header cannot be read. Fill it in again',
  } as Record<string, string>,
  status: (status: string) => `The system answered with status ${status}`,
};

const nl: typeof en = {
  method: 'Methode',
  address: 'Adres',
  addressHint:
    'Begint met https://. Na de naam van het systeem kun je {{ typen om iets in te vullen.',
  format: 'Soort inhoud',
  formats: { json: 'JSON', text: 'Iets anders' },
  textHint:
    'Voeg een header Content-Type toe om te zeggen wat het is. Zonder die header is het platte tekst.',
  content: 'Inhoud',
  contentHint: 'Typ {{ om iets in te vullen, zoals een antwoord.',
  jsonHint:
    'Zoals {"email": "{{contact:email}}"}. Zonder aanhalingstekens om een tag blijft een getal een getal.',
  headers: 'Headers',
  aHeader: 'de header',
  addHeader: 'Header toevoegen',
  removeHeader: (name) => `${name} verwijderen`,
  name: 'Header',
  value: 'Waarde',
  secret: 'Geheim houden',
  secretHint: 'Voor een sleutel of wachtwoord. Niemand kan het daarna nog lezen.',
  valueHint: 'Gaat alleen naar het adres hierboven. Bij een ander adres vul je het opnieuw in.',
  saveSecret: 'Waarde opslaan',
  secretSaved: 'De waarde is opgeslagen.',
  replaceSecret: 'Vervangen',
  answer:
    'Als het systeem niet antwoordt of een probleem heeft, probeert Vocator het tot een dag lang opnieuw. Het antwoord zelf verandert niets.',

  wouldSend: (method) => `Zou dit met ${method} versturen naar:`,
  problems: {
    address: 'Het adres klopt niet',
    host: 'De host staat niet in de lijst met toegestane hosts',
    private:
      'De host wijst naar je eigen netwerk, en dat IP-adres staat niet in de lijst met toegestane hosts',
    offline: 'Het systeem antwoordt niet',
    secret: 'De geheime waarde van een header is niet te lezen. Vul die opnieuw in',
  },
  status: (status) => `Het systeem antwoordde met status ${status}`,
};

export const systemWords = { en, nl };

/** Says a problem of this step. Nothing when it is about something else. */
export function saySystemProblem(problem: string, text: typeof en) {
  const [, kind = '', status = ''] = problem.match(/^system:(\w+)(?::(\d+))?$/) ?? [];
  return kind === 'status' ? text.status(status) : text.problems[kind];
}
