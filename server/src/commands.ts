import { sure } from './sure.ts';

interface Command {
  name: string;
  /** Whether people put it on a schedule, and do not only run it by hand. */
  scheduled: boolean;
  /** What it does, for `--help` and for the page with commands in the settings. */
  description: string;
  descriptions: Record<string, string>;
}

/** Every command except `start`, because that is Vocator itself. */
export const commands = [
  {
    ...{ name: 'email:send', scheduled: true },
    description:
      'Sends broadcasts, and emails to contacts that wait because the mail service did not answer.',
    descriptions: {
      nl: 'Verstuurt broadcasts, en e-mails aan contacten die wachten omdat de maildienst niet antwoordde.',
    },
  },
  {
    ...{ name: 'campaign:run', scheduled: true },
    description: 'Does the steps of campaigns whose time has come, such as sending an email.',
    descriptions: {
      nl: 'Voert de stappen van campagnes uit waarvan de tijd is gekomen, zoals een e-mail versturen.',
    },
  },
  {
    ...{ name: 'segment:update', scheduled: true },
    description:
      'Fills the segments: it finds out who fits the rules now, and who does not any more.',
    descriptions: {
      nl: 'Vult de segmenten: zoekt uit wie nu aan de regels voldoet, en wie niet meer.',
    },
  },
  {
    ...{ name: 'bulk-change:run', scheduled: true },
    description:
      'Does the changes of more than 500 contacts at once that people started in Vocator.',
    descriptions: {
      nl: 'Doet de wijzigingen van meer dan 500 contacten tegelijk die mensen in Vocator zijn begonnen.',
    },
  },
  {
    ...{ name: 'import:run', scheduled: true },
    description:
      'Checks and imports files with more than 500 rows, and emails who started an import.',
    descriptions: {
      nl: 'Controleert en importeert bestanden met meer dan 500 rijen, en mailt wie een import begon.',
    },
  },
  {
    ...{ name: 'duplicate:find', scheduled: true },
    description:
      'Looks for possible duplicates after a duplicate rule or a plugin changed something.',
    descriptions: {
      nl: 'Zoekt mogelijke dubbele contacten nadat een regel of een plugin iets heeft veranderd.',
    },
  },
  {
    ...{ name: 'api:app:notify', scheduled: true },
    description:
      'Emails people about their apps that stop soon, 14 days and 1 day before the end date.',
    descriptions: {
      nl: 'Mailt mensen over hun apps die binnenkort stoppen, 14 dagen en 1 dag voor de einddatum.',
    },
  },
  {
    ...{ name: 'form:entry:retry', scheduled: true },
    description:
      'Tries again what failed after people sent a form, such as an email to a colleague.',
    descriptions: {
      nl: 'Probeert opnieuw wat mislukte nadat mensen een formulier verstuurden, zoals een e-mail aan een collega.',
    },
  },
  {
    ...{ name: 'form:entry:clean-up', scheduled: true },
    description: 'Deletes entries of forms that are too old, and suspected spam after 30 days.',
    descriptions: {
      nl: 'Verwijdert inzendingen van formulieren die te oud zijn, en vermoedelijke spam na 30 dagen.',
    },
  },
  {
    ...{ name: 'visit:clean-up', scheduled: true },
    description: 'Deletes visits of websites and anonymous visitors that are too old.',
    descriptions: {
      nl: 'Verwijdert bezoeken aan websites en anonieme bezoekers die te oud zijn.',
    },
  },
  {
    ...{ name: 'bin:clean-up', scheduled: true },
    description: 'Deletes for good what has been in the bin for 30 days.',
    descriptions: { nl: 'Verwijdert definitief wat 30 dagen in de prullenbak zit.' },
  },
  {
    ...{ name: 'bounce:read', scheduled: true },
    description: 'Reads the mailboxes where emails come back, for mail servers with SMTP.',
    descriptions: { nl: 'Leest de mailboxen waar e-mails terugkomen, voor mailservers met SMTP.' },
  },
  {
    ...{ name: 'domain:check', scheduled: true },
    description:
      'Checks whether SPF, DKIM and DMARC are right for the domain that you send emails from.',
    descriptions: {
      nl: 'Controleert of SPF, DKIM en DMARC goed staan voor het domein waarvandaan je e-mails verstuurt.',
    },
  },
  {
    ...{ name: 'cleanup:run', scheduled: true },
    description: 'Deletes what Vocator does not keep, such as old sign-ins and old activity.',
    descriptions: {
      nl: 'Verwijdert wat Vocator niet bewaart, zoals oude aanmeldingen en oude activiteit.',
    },
  },
  {
    ...{ name: 'admin:create', scheduled: false },
    description: 'Makes someone an administrator, who can do everything in Vocator.',
    descriptions: { nl: 'Maakt iemand beheerder, die alles kan in Vocator.' },
  },
  {
    ...{ name: 'user:two-step:reset', scheduled: false },
    description:
      'Takes away the second step of someone who lost their phone, passkeys and backup codes.',
    descriptions: {
      nl: 'Haalt de tweede stap weg van iemand die telefoon, passkeys en back-upcodes kwijt is.',
    },
  },
  {
    ...{ name: 'ip-list:disable', scheduled: false },
    description:
      'Lets every IP address open Vocator again, for when nobody on the list can get in.',
    descriptions: {
      nl: 'Laat elk IP-adres Vocator weer openen, voor als niemand op de lijst erin kan.',
    },
  },
  {
    ...{ name: 'database:migrate', scheduled: false },
    description: 'Updates the tables in the database, of Vocator and of its plugins.',
    descriptions: { nl: 'Werkt de tabellen in de database bij, van Vocator en van de plugins.' },
  },
  {
    ...{ name: 'plugin:list', scheduled: false },
    description: 'Shows the plugins that are installed.',
    descriptions: { nl: 'Toont de plugins die geïnstalleerd zijn.' },
  },
  {
    ...{ name: 'plugin:add', scheduled: false },
    description: 'Installs a plugin. Run database:migrate after it, and restart Vocator.',
    descriptions: {
      nl: 'Installeert een plugin. Voer daarna database:migrate uit en herstart Vocator.',
    },
  },
  {
    ...{ name: 'plugin:remove', scheduled: false },
    description: 'Removes a plugin. Restart Vocator after it.',
    descriptions: { nl: 'Verwijdert een plugin. Herstart Vocator daarna.' },
  },
] as const satisfies Command[];

export type CommandName = (typeof commands)[number]['name'];

export const isCommand = (name = ''): name is CommandName =>
  commands.some((command) => command.name === name);

export const describe = (name: CommandName) =>
  sure(commands.find((command) => command.name === name)).description;
